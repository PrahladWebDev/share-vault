import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Clock, Eye, Flag, ShieldCheck, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { filesAPI } from '../api/files';
import { formatBytes, formatDateTime, getErrorMessage, getMimeIcon } from '../utils/formatters';
import { decryptStream } from '../utils/crypto';
import Spinner from '../components/ui/Spinner';
import Modal from '../components/ui/Modal';
import Select from '../components/ui/Select';
import FilePreview from '../components/share/FilePreview';
import { PasswordGate, PublicError, PublicLayout, PublicLoading } from '../components/share/PublicLayout';

const REASONS = [
  ['malware', 'Virus or harmful file'],
  ['copyright', 'Copyright problem'],
  ['illegal', 'Illegal content'],
  ['personal_info', 'My private information'],
  ['spam', 'Spam or scam'],
  ['other', 'Something else'],
];

const ReportDialog = ({ token, onClose }) => {
  const [reason, setReason] = useState('malware');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await filesAPI.report(token, { reason, details });
      toast.success(res.data.message);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Report this file" size="sm">
      <form onSubmit={submit} className="space-y-4">
        <Select label="What's wrong?" value={reason} onChange={(e) => setReason(e.target.value)}>
          {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <div>
          <label htmlFor="report-details" className="label">Details (optional)</label>
          <textarea id="report-details" rows={3} maxLength={1000} className="input-field" value={details} onChange={(e) => setDetails(e.target.value)} />
        </div>
        <button type="submit" disabled={busy} className="btn-danger w-full">
          {busy ? <Spinner size="sm" /> : 'Send report'}
        </button>
      </form>
    </Modal>
  );
};

const Tile = ({ value, label, tone = 'text-white' }) => (
  <div className="p-3 bg-brand-600/10 rounded-2xl">
    <p className={`text-sm font-semibold leading-6 ${tone}`}>{value}</p>
    <p className="text-xs text-gray-400">{label}</p>
  </div>
);

const saveAs = (href, name) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

const ShareDownloadPage = () => {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [accessKey, setAccessKey] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [reporting, setReporting] = useState(false);

  const secret = new URLSearchParams(window.location.hash.slice(1)).get('k');

  const load = useCallback((key) => {
    filesAPI
      .getFileInfo(token, key)
      .then((res) => {
        setAccessKey(key || null);
        setInfo(res.data.data);
      })
      .catch((err) => setError(err.response?.data?.message || 'File not found or link has expired'));
  }, [token]);

  useEffect(() => { load(); }, [load]);

  if (error) return <PublicError title="File Not Available" message={error} />;
  if (!info) return <PublicLoading />;
  if (info.locked) {
    return (
      <PasswordGate
        unlock={(password) => filesAPI.unlock(token, password).then((r) => r.data.data.key)}
        onUnlocked={load}
      />
    );
  }

  const downloadEncrypted = async () => {
    setBusy(true);
    setProgress(0);
    try {
      const res = await fetch(filesAPI.getDownloadUrl(token, accessKey));
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'Download failed');
      let blob;
      try {
        blob = await decryptStream(res.body, secret, info.mimeType, info.size, setProgress);
      } catch {
        throw new Error('Could not decrypt this file. Check that you have the full link');
      }
      const url = URL.createObjectURL(blob);
      saveAs(url, info.originalName);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleDownload = () => {
    if (info.encrypted) return downloadEncrypted();
    setBusy(true);
    saveAs(filesAPI.getDownloadUrl(token, accessKey), info.originalName);
    setTimeout(() => setBusy(false), 2000);
    return undefined;
  };

  const viewUrl = filesAPI.getViewUrl(token, accessKey);
  const cannotDecrypt = info.encrypted && !secret;

  return (
    <PublicLayout wide={info.isViewable}>
      <div className="surface text-center p-6 sm:p-8 animate-slide-up">
        {info.isViewable ? (
          <div className="mb-6">
            <FilePreview name={info.originalName} mimeType={info.mimeType} size={info.size} url={viewUrl} />
          </div>
        ) : (
          <div className="mx-auto mb-5 h-24 w-24 rounded-[28px] bg-brand-600/15 flex items-center justify-center text-5xl">
            {getMimeIcon(info.mimeType)}
          </div>
        )}

        <h1 className="text-xl font-bold text-white mb-1.5 break-all tracking-tight">{info.originalName}</h1>
        <p className="text-sm text-gray-400 mb-6">
          {formatBytes(info.size)} · shared by {info.ownerName}
        </p>

        <div className="grid grid-cols-3 gap-3 mb-6">
          {info.downloadsLeft !== null
            ? <Tile value={info.downloadsLeft} label={info.downloadsLeft === 1 ? 'Download left' : 'Downloads left'} tone="text-yellow-300" />
            : <Tile value={info.downloadCount || 0} label="Downloads" />}
          <Tile value={new Date(info.uploadedAt).toLocaleDateString()} label="Uploaded" />
          {info.expiresAt
            ? <Tile value={new Date(info.expiresAt).toLocaleDateString()} label="Expires" tone="text-yellow-300" />
            : <Tile value="Never" label="Expires" tone="text-emerald-300" />}
        </div>

        {info.expiresAt && (
          <div className="inline-flex items-center gap-2 justify-center mb-6 px-3 py-1.5 rounded-full bg-yellow-500/10 text-xs text-yellow-300">
            <Clock size={13} />
            Link expires {formatDateTime(info.expiresAt)}
          </div>
        )}

        {info.encrypted && (
          <div className={`mb-6 p-4 rounded-2xl text-left text-xs leading-relaxed flex gap-3 ${cannotDecrypt ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'}`}>
            {cannotDecrypt ? <ShieldAlert size={18} className="flex-shrink-0" /> : <ShieldCheck size={18} className="flex-shrink-0" />}
            {cannotDecrypt
              ? 'This link is missing its secret key (the part after #). Ask the sender for the full link.'
              : "End-to-end encrypted. We can't read this file, so it hasn't been virus scanned. Only open it if you trust the sender."}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-3">
          {info.isViewable && (
            <a href={filesAPI.getOpenUrl(token, info.mimeType, accessKey)} target="_blank" rel="noreferrer" className="btn-secondary flex-1 min-h-[48px] text-base">
              <Eye size={18} />
              Open
            </a>
          )}
          <button type="button" onClick={handleDownload} disabled={busy || cannotDecrypt} className="btn-primary flex-1 min-h-[48px] text-base">
            {busy ? <Spinner size="sm" /> : <Download size={18} />}
            {progress !== null ? `Decrypting ${progress}%` : busy ? 'Starting download...' : 'Download'}
          </button>
        </div>

        <div className="flex items-center justify-center gap-3 mt-5 text-xs text-gray-500">
          <span>No account needed</span>
          <button type="button" onClick={() => setReporting(true)} className="inline-flex items-center gap-1 hover:text-red-300 transition-colors">
            <Flag size={12} />
            Report file
          </button>
        </div>
      </div>
      {reporting && <ReportDialog token={token} onClose={() => setReporting(false)} />}
    </PublicLayout>
  );
};

export default ShareDownloadPage;
