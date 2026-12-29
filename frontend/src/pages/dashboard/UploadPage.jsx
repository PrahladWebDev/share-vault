import { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { filesAPI } from '../../api/files';
import { encryptFile, saveFileKey } from '../../utils/crypto';
import { copyText, expiryOptionsFor } from '../../utils/share';
import { uploadInParts } from '../../utils/uploader';
import { formatBytes, getErrorMessage, getMimeIcon } from '../../utils/formatters';
import Spinner from '../../components/ui/Spinner';
import Field from '../../components/ui/Field';
import Select from '../../components/ui/Select';
import Toggle from '../../components/ui/Toggle';
import toast from 'react-hot-toast';
import {
  Upload,
  X,
  FileCheck,
  AlertTriangle,
  CloudUpload,
  Copy,
  Check,
  Eye,
  ExternalLink,
  XCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

// Encrypting and decrypting happen in the browser, which can't handle huge files.
const MAX_ENCRYPTED_SIZE = 1024 * 1024 * 1024;

const DEFAULT_OPTIONS = { expiry: '', password: '', maxDownloads: '', folder: '', encrypted: false };

// Per-item statuses: 'pending' | 'encrypting' | 'uploading' | 'processing' | 'done' | 'error' | 'skipped'
// 'uploading' = bytes still going to the server (real progress %).
// 'processing' = server has the file and is scanning it / pushing to MinIO;
//   we poll GET /files/:id/status until this resolves to 'done' or 'error'.
// Polling backs off over time so a long scan (big files can take many minutes)
// doesn't hammer the API: ~1.5s at first, then 3s, then 5s.
const pollDelay = (elapsedMs) => (elapsedMs < 20000 ? 1500 : elapsedMs < 120000 ? 3000 : 5000);
const POLL_TIMEOUT_MS = 45 * 60 * 1000; // give up after 45 min (large files scan slowly)
const MAX_TRANSIENT_POLL_FAILURES = 12; // consecutive 429 / network / gateway errors tolerated

const pollUntilReady = (fileId, onUpdate) =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    let transientFailures = 0;
    const tick = async () => {
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        return resolve({ ok: false, message: 'Timed out waiting for processing to finish' });
      }
      try {
        const res = await filesAPI.getUploadStatus(fileId);
        transientFailures = 0;
        const s = res.data.data;
        if (s.status === 'ready') return resolve({ ok: true, status: s });
        if (s.status === 'rejected' || s.status === 'failed') {
          return resolve({ ok: false, message: s.statusMessage || 'Upload could not be processed' });
        }
        onUpdate?.(s);
        setTimeout(tick, pollDelay(Date.now() - startedAt));
      } catch (err) {
        // The file is still being processed on the server. A rate-limit (429),
        // gateway hiccup or dropped connection must not mark the upload as failed.
        const code = err?.response?.status;
        const transient = !err?.response || code === 429 || (code >= 502 && code <= 504);
        transientFailures += 1;
        if (transient && transientFailures <= MAX_TRANSIENT_POLL_FAILURES) {
          return setTimeout(tick, Math.max(pollDelay(Date.now() - startedAt), 5000));
        }
        return resolve({ ok: false, message: getErrorMessage(err) });
      }
    };
    tick();
  });

let nextId = 0;
const makeQueueItem = (file) => ({
  id: `${Date.now()}-${nextId++}`,
  file,
  status: 'pending',
  progress: 0,
  result: null, // { originalName, size, shareToken, shareUrl, isViewable, mimeType }
  error: null,
});

const UploadPage = () => {
  const [queue, setQueue] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [batchDone, setBatchDone] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const fileInputRef = useRef(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { isAdmin } = useAuth();
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const setOption = (key, value) => setOptions((o) => ({ ...o, [key]: value }));

  const { data: limitData, refetch: refetchLimit } = useQuery({
    queryKey: ['upload-limit'],
    queryFn: () => filesAPI.getUploadLimit().then((r) => r.data.data),
  });
  const { data: folders = [] } = useQuery({
    queryKey: ['folders'],
    queryFn: () => filesAPI.getFolders().then((r) => r.data.data.folders),
  });
  const maxSize = limitData?.maxFileSize ?? null; // null = no limit
  const dailyLimit = limitData?.limit;

  const hasQueue = queue.length > 0;
  const completed = queue.filter((q) => q.status === 'done');
  const failed = queue.filter((q) => q.status === 'error');
  const skipped = queue.filter((q) => q.status === 'skipped');

  const addFiles = useCallback((fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    const accepted = [];
    for (const f of incoming) {
      if (maxSize !== null && f.size > maxSize) {
        toast.error(`"${f.name}" is too large. Maximum size is ${formatBytes(maxSize)}.`);
        continue;
      }
      accepted.push(makeQueueItem(f));
    }
    if (!accepted.length) return;

    setBatchDone(false);
    setQueue((prev) => [...prev, ...accepted]);
  }, [maxSize]);

  // Ctrl+V anywhere on this page adds a screenshot or copied file.
  useEffect(() => {
    const onPaste = (e) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (!files.length || isUploading) return;
      e.preventDefault();
      const stamp = new Date().toLocaleString('sv').replace(/[: ]/g, '-');
      addFiles(files.map((f, i) =>
        /^image\.\w+$/.test(f.name)
          ? new File([f], `screenshot-${stamp}${i ? `-${i}` : ''}.${f.name.split('.').pop()}`, { type: f.type })
          : f
      ));
      toast.success(files.length === 1 ? 'Added from clipboard' : `${files.length} files added from clipboard`);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles, isUploading]);

  // Reloading mid-upload is recoverable, but worth a warning.
  useEffect(() => {
    if (!isUploading) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isUploading]);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    addFiles(e.dataTransfer.files);
  }, [addFiles, isUploading]);

  const removeItem = (id) => {
    setQueue((prev) => prev.filter((q) => q.id !== id));
  };

  const clearAll = () => {
    setQueue([]);
    setBatchDone(false);
  };

  const updateItem = (id, patch) => {
    setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const handleUploadAll = async () => {
    const pending = queue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (!pending.length) return;

    setIsUploading(true);
    setBatchDone(false);

    let limitReachedMidBatch = false;
    const apiOptions = {
      ...(options.expiry && { expiresInHours: options.expiry === 'never' ? null : Number(options.expiry) }),
      ...(options.password && { password: options.password }),
      ...(options.maxDownloads && { maxDownloads: Number(options.maxDownloads) }),
      ...(options.folder && { folder: options.folder }),
      ...(options.encrypted && { encrypted: true }),
    };

    for (const item of pending) {
      if (limitReachedMidBatch) {
        updateItem(item.id, { status: 'skipped', error: 'Skipped — upload limit reached, please try again later' });
        continue;
      }

      if (options.encrypted && item.file.size > MAX_ENCRYPTED_SIZE) {
        updateItem(item.id, { status: 'error', error: 'Encrypted files can be up to 1 GB' });
        continue;
      }
      updateItem(item.id, { status: options.encrypted ? 'encrypting' : 'uploading', progress: 0, error: null });

      try {
        const { file } = item;
        let blob = file;
        let secret = null;
        if (options.encrypted) {
          const encrypted = await encryptFile(file, (pct) => updateItem(item.id, { progress: pct }));
          blob = encrypted.blob;
          secret = encrypted.key;
          updateItem(item.id, { status: 'uploading', progress: 0 });
        }

        // Resolves once the server has every part; scanning and storing come next.
        const accepted = await uploadInParts({
          blob,
          name: file.name,
          mimeType: file.type,
          options: apiOptions,
          // Each encryption uses a new key, so those can't resume after a reload.
          fingerprint: secret ? `enc:${item.id}:${secret.slice(0, 6)}` : `${file.name}:${file.size}:${file.lastModified}`,
          onProgress: (pct) => updateItem(item.id, { progress: pct }),
          onRetry: (retrying) => updateItem(item.id, { retrying }),
        });
        if (secret) saveFileKey(accepted.id, secret);

        updateItem(item.id, { status: 'processing', progress: 100, result: accepted });

        const outcome = await pollUntilReady(accepted.id, () => {
          // Still processing — nothing new to show yet, the "Scanning &
          // storing…" label already covers it.
        });

        if (outcome.ok) {
          updateItem(item.id, {
            status: 'done',
            result: {
              ...accepted,
              isViewable: outcome.status.isViewable,
              shareUrl: secret ? `${outcome.status.shareUrl}#k=${secret}` : outcome.status.shareUrl,
            },
          });
        } else {
          updateItem(item.id, { status: 'error', error: outcome.message });
        }
      } catch (err) {
        if (err?.response?.status === 429) {
          // Show the server's own wording: it can be the daily limit (regular
          // users) or a request-rate limit (anyone), and they need different fixes.
          limitReachedMidBatch = true;
          updateItem(item.id, { status: 'skipped', error: getErrorMessage(err) });
        } else {
          updateItem(item.id, { status: 'error', error: getErrorMessage(err) });
        }
      }
    }

    setIsUploading(false);
    setBatchDone(true);

    qc.invalidateQueries(['dashboard-stats']);
    qc.invalidateQueries(['my-files']);
    refetchLimit();
  };

  const handleCopyLink = async (item) => {
    if (!item.result?.shareUrl) return;
    if (!(await copyText(item.result.shareUrl))) {
      toast.error('Could not copy the link');
      return;
    }
    setCopiedId(item.id);
    toast.success('Link copied!');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyAllLinks = async () => {
    const lines = completed
      .filter((q) => q.result?.shareUrl)
      .map((q) => `${q.result.originalName} - ${q.result.shareUrl}`);
    if (!lines.length) return;
    if (!(await copyText(lines.join('\n')))) {
      toast.error('Could not copy the links');
      return;
    }
    setCopiedAll(true);
    toast.success('All links copied!');
    setTimeout(() => setCopiedAll(false), 2500);
  };

  const limitReached = !isAdmin && limitData?.limitReached;
  const allSettled = hasQueue && queue.every((q) => ['done', 'error', 'skipped'].includes(q.status));

  return (
    <div className="page-container max-w-3xl">
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Upload Files</h1>
          <p className="text-gray-400 text-sm mt-1">
            {isAdmin ? 'Unlimited uploads with no size restrictions' : `${limitData?.remaining ?? '–'} of ${dailyLimit ?? '–'} uploads remaining today`}
          </p>
        </div>
      </div>

      {/* Limit warning */}
      {limitReached && (
        <div className="mb-6 p-4 bg-yellow-900/20 border border-yellow-800/40 rounded-2xl flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-yellow-400 flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-yellow-300">Daily limit reached</p>
            <p className="text-xs text-yellow-500 mt-0.5">You've used all {dailyLimit} uploads for the current 24-hour window.</p>
          </div>
        </div>
      )}

      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); if (!isUploading) setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => !isUploading && fileInputRef.current?.click()}
        className={`relative border-2 border-dashed rounded-3xl p-8 transition-all duration-300 text-center ${
          isUploading ? 'cursor-default opacity-70' : 'cursor-pointer'
        } ${
          isDragging
            ? 'border-brand-500 bg-brand-900/20 scale-[1.02] animate-drop-glow'
            : limitReached
            ? 'border-vault-border opacity-50 cursor-not-allowed'
            : 'border-vault-border hover:border-brand-600/50 hover:bg-brand-900/10 hover:scale-[1.01]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
          disabled={limitReached || isUploading}
        />

        <div className="flex flex-col items-center">
          <div
            className={`p-4 rounded-full mb-4 border transition-all duration-300 ${
              isDragging
                ? 'bg-brand-600/20 border-brand-500/50 animate-float'
                : 'bg-vault-muted border-vault-border'
            }`}
          >
            <CloudUpload className={`h-10 w-10 transition-colors duration-300 ${isDragging ? 'text-brand-400' : 'text-gray-500'}`} />
          </div>
          <p className="text-base font-medium text-white mb-1">
            {isDragging ? 'Drop to add' : 'Drop files here'}
          </p>
          <p className="text-sm text-gray-500">or click to browse · or paste a screenshot</p>
          <p className="text-xs text-gray-600 mt-3">
            {isAdmin ? 'Any file type, any size' : `Up to ${formatBytes(maxSize)} each · All file types`}
          </p>
        </div>
      </div>

      {/* Sharing options, applied to every file in this batch */}
      {hasQueue && !allSettled && (
        <fieldset disabled={isUploading} className="card mt-6 space-y-4 disabled:opacity-60">
          <legend className="sr-only">Sharing options</legend>
          <div className="grid sm:grid-cols-2 gap-4">
            <Select label="Link expires after" value={options.expiry} onChange={(e) => setOption('expiry', e.target.value)}>
              <option value="">{isAdmin ? 'Default (never)' : 'Default (1 day)'}</option>
              {expiryOptionsFor(limitData?.maxExpiryHours).filter((o) => (isAdmin ? o.hours : o.hours !== 24)).map((o) => (
                <option key={o.label} value={o.hours}>{o.label}</option>
              ))}
            </Select>
            <Field label="Download limit" type="number" min="1" placeholder="No limit" value={options.maxDownloads} onChange={(e) => setOption('maxDownloads', e.target.value)} />
            <Field label="Password" autoComplete="off" maxLength={72} placeholder="No password" value={options.password} onChange={(e) => setOption('password', e.target.value)} />
            <Select label="Folder" value={options.folder} onChange={(e) => setOption('folder', e.target.value)}>
              <option value="">No folder</option>
              {folders.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
            </Select>
          </div>
          <Toggle
            checked={options.encrypted}
            onChange={(v) => setOption('encrypted', v)}
            label="End-to-end encryption"
            description="Only people with the full link can open the file, not even us. There is no preview or virus scan, the file name stays visible to us, and a lost link can't be recovered."
          />
        </fieldset>
      )}

      {/* Queue */}
      {hasQueue && (
        <div className="mt-6 space-y-2">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-medium text-gray-300">
              {queue.length} file{queue.length !== 1 ? 's' : ''} selected
            </p>
            {!isUploading && (
              <button onClick={clearAll} className="text-xs text-gray-500 hover:text-red-400 transition-colors">
                Clear all
              </button>
            )}
          </div>

          {queue.map((item) => (
            <div key={item.id} className="card py-3 px-4 animate-slide-up">
              <div className="flex items-center gap-3">
                <div className="text-xl flex-shrink-0">
                  {item.status === 'done' ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-400 animate-pop-in" />
                  ) : item.status === 'error' ? (
                    <XCircle className="h-5 w-5 text-red-400" />
                  ) : item.status === 'skipped' ? (
                    <AlertTriangle className="h-5 w-5 text-yellow-400" />
                  ) : ['encrypting', 'uploading', 'processing'].includes(item.status) ? (
                    <Loader2 className="h-5 w-5 text-brand-400 animate-spin" />
                  ) : (
                    getMimeIcon(item.file.type)
                  )}
                </div>
                <div className="text-left flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{item.file.name}</p>
                  <p className="text-xs text-gray-500">
                    {formatBytes(item.file.size)}
                    {item.status === 'encrypting' && ` · Encrypting ${item.progress}%`}
                    {item.status === 'uploading' && (item.retrying ? ' · Connection lost, trying again…' : ` · Uploading ${item.progress}%`)}
                    {item.status === 'processing' && ' · Scanning & storing…'}
                    {item.status === 'error' && ` · ${item.error}`}
                    {item.status === 'skipped' && ` · ${item.error}`}
                    {item.status === 'done' && ' · Uploaded'}
                  </p>
                  {['encrypting', 'uploading'].includes(item.status) && (
                    <div className="w-full bg-vault-muted rounded-full h-1.5 mt-2 overflow-hidden">
                      <div
                        className="relative bg-gradient-to-r from-brand-600 to-brand-400 h-1.5 rounded-full transition-all duration-300 overflow-hidden"
                        style={{ width: `${item.progress}%` }}
                      >
                        <div className="absolute inset-0 progress-stripes animate-progress-stripes" />
                      </div>
                    </div>
                  )}
                  {item.status === 'processing' && (
                    <div className="w-full bg-vault-muted rounded-full h-1.5 mt-2 overflow-hidden">
                      <div className="bg-gradient-to-r from-brand-600 to-brand-400 h-1.5 rounded-full w-full animate-pulse" />
                    </div>
                  )}
                </div>

                {item.status === 'pending' && !isUploading && (
                  <button
                    onClick={() => removeItem(item.id)}
                    className="p-2 rounded-full text-gray-500 hover:text-white hover:bg-vault-muted transition-colors flex-shrink-0"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              {/* Per-file result: share link + view */}
              {item.status === 'done' && item.result?.shareUrl && (
                <div className="mt-3 pt-3 border-t border-vault-border flex items-center gap-2 animate-fade-in">
                  <input
                    type="text"
                    readOnly
                    value={item.result.shareUrl}
                    className="input-field text-xs font-mono py-1.5"
                    onClick={(e) => e.target.select()}
                  />
                  <button
                    onClick={() => handleCopyLink(item)}
                    className="btn-secondary text-xs flex-shrink-0 py-1.5"
                  >
                    {copiedId === item.id ? <Check size={13} className="text-green-300" /> : <Copy size={13} />}
                  </button>
                  {item.result.isViewable && !item.result.hasPassword && !item.result.maxDownloads && (
                    <a
                      href={filesAPI.getOpenUrl(item.result.shareToken, item.result.mimeType)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary text-xs flex-shrink-0 py-1.5"
                    >
                      <Eye size={13} />
                      View
                    </a>
                  )}
                </div>
              )}
            </div>
          ))}

          {!allSettled && (
            <button
              onClick={handleUploadAll}
              disabled={isUploading || limitReached}
              className="btn-primary w-full py-3 mt-3"
            >
              {isUploading ? (
                <>
                  <Spinner size="sm" />
                  Uploading {completed.length}/{queue.length}...
                </>
              ) : (
                <>
                  <Upload size={16} />
                  Upload {queue.length} File{queue.length !== 1 ? 's' : ''}
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* All uploads complete — share-all summary */}
      {batchDone && completed.length > 0 && (
        <div className="mt-6 p-5 bg-emerald-900/20 border border-emerald-800/40 rounded-2xl animate-slide-up">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <FileCheck className="h-6 w-6 text-emerald-400 flex-shrink-0 animate-pop-in" />
              <div>
                <p className="text-sm font-semibold text-emerald-300">
                  {completed.length} file{completed.length !== 1 ? 's' : ''} uploaded successfully
                </p>
                {(failed.length > 0 || skipped.length > 0) && (
                  <p className="text-xs text-yellow-500 mt-0.5">
                    {failed.length > 0 && `${failed.length} failed`}
                    {failed.length > 0 && skipped.length > 0 && ' · '}
                    {skipped.length > 0 && `${skipped.length} skipped (limit reached)`}
                  </p>
                )}
              </div>
            </div>
            <button onClick={handleCopyAllLinks} className="btn-secondary text-xs flex-shrink-0">
              {copiedAll ? <Check size={13} className="text-green-300" /> : <Copy size={13} />}
              Copy All Links
            </button>
          </div>

          <div className="space-y-2">
            {completed.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 p-2.5 bg-vault-dark/60 rounded-xl border border-vault-border"
              >
                <span className="text-lg flex-shrink-0">{getMimeIcon(item.result?.mimeType)}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-white truncate">{item.result?.originalName}</p>
                  <p className="text-[11px] text-gray-500 truncate font-mono">{item.result?.shareUrl}</p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {item.result?.isViewable && !item.result.hasPassword && !item.result.maxDownloads && (
                    <a
                      href={filesAPI.getOpenUrl(item.result.shareToken, item.result.mimeType)}
                      target="_blank"
                      rel="noreferrer"
                      title="View"
                      className="p-2 rounded-full text-gray-400 hover:text-white hover:bg-vault-muted transition-colors"
                    >
                      <Eye size={14} />
                    </a>
                  )}
                  <a
                    href={item.result?.shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="Open share page"
                    className="p-2 rounded-full text-gray-400 hover:text-white hover:bg-vault-muted transition-colors"
                  >
                    <ExternalLink size={14} />
                  </a>
                  <button
                    onClick={() => handleCopyLink(item)}
                    title="Copy link"
                    className="p-2 rounded-full text-gray-400 hover:text-white hover:bg-vault-muted transition-colors"
                  >
                    {copiedId === item.id ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-2 mt-4">
            <button onClick={clearAll} className="btn-secondary text-xs">
              Upload more
            </button>
            <button onClick={() => navigate('/files')} className="btn-primary text-xs">
              View my files
            </button>
          </div>
        </div>
      )}

      {/* Info */}
      {!isAdmin && !hasQueue && (
        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="card text-center">
            <p className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono">{limitData?.remaining ?? '–'}</p>
            <p className="text-xs text-gray-500 mt-0.5">Uploads left today</p>
          </div>
          <div className="card text-center">
            <p className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono">1–{Math.round((limitData?.maxExpiryHours || 168) / 24)}d</p>
            <p className="text-xs text-gray-500 mt-0.5">Auto-expiry, you choose</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default UploadPage;
