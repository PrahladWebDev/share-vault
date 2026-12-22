import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, Check, RefreshCw, ExternalLink, QrCode, Mail, MessageCircle, Download, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import Spinner from '../ui/Spinner';
import Field from '../ui/Field';
import Select from '../ui/Select';
import { filesAPI } from '../../api/files';
import { useConfig } from '../../api/misc';
import { formatDateTime, formatCountdown, getErrorMessage } from '../../utils/formatters';
import { copyText, expiryOptionsFor, missingKey, shareUrlFor } from '../../utils/share';

const ShareDialog = ({ file: initial, onClose, maxExpiryHours = 168 }) => {
  const [file, setFile] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [panel, setPanel] = useState(null); // 'qr' | 'email' | null
  const [busy, setBusy] = useState(null);
  const [expiry, setExpiry] = useState('keep');
  const [password, setPassword] = useState('');
  const [maxDownloads, setMaxDownloads] = useState(initial.maxDownloads ?? '');
  const [slug, setSlug] = useState('');
  const [email, setEmail] = useState({ to: '', message: '' });
  const config = useConfig();
  const qc = useQueryClient();

  const url = shareUrlFor(file);
  const lostKey = missingKey(file);

  const run = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const apply = (changes, message) =>
    run('save', async () => {
      const res = await filesAPI.updateFile(file._id, changes);
      setFile((f) => ({ ...f, ...res.data.data.file }));
      setExpiry('keep');
      setPassword('');
      setSlug('');
      qc.invalidateQueries({ queryKey: ['my-files'] });
      toast.success(message);
    });

  const save = (e) => {
    e.preventDefault();
    const changes = {};
    if (expiry !== 'keep') changes.expiresInHours = expiry === 'never' ? null : Number(expiry);
    if (password) changes.password = password;
    if (slug) changes.slug = slug;
    if (String(maxDownloads) !== String(file.maxDownloads ?? '')) {
      changes.maxDownloads = maxDownloads === '' ? null : Number(maxDownloads);
    }
    if (!Object.keys(changes).length) return toast('Nothing to change');
    return apply(changes, 'Link settings saved');
  };

  const handleCopy = async () => {
    if (!(await copyText(url))) return toast.error('Could not copy. Select the link and copy it');
    setCopied(true);
    toast.success('Link copied to clipboard!');
    return setTimeout(() => setCopied(false), 3000);
  };

  const newLink = () =>
    run('link', async () => {
      const res = await filesAPI.generateShareLink(file._id);
      setFile((f) => ({ ...f, shareToken: res.data.data.shareToken }));
      qc.invalidateQueries({ queryKey: ['my-files'] });
      toast.success('New link made. The old one no longer works');
    });

  const sendEmail = (e) => {
    e.preventDefault();
    run('email', async () => {
      const res = await filesAPI.emailLink(file._id, email);
      toast.success(res.data.message);
      setEmail({ to: '', message: '' });
      setPanel(null);
    });
  };

  const saveQr = () => {
    const a = document.createElement('a');
    a.href = document.getElementById('share-qr').toDataURL('image/png');
    a.download = 'sharevault-qr.png';
    a.click();
  };

  const toggle = (name) => setPanel((p) => (p === name ? null : name));

  return (
    <Modal isOpen onClose={onClose} title="Share File" size="md">
      <div className="space-y-5">
        <div>
          <p className="text-base font-medium text-white mb-2 break-all">{file.originalName}</p>
          {file.expiresAt ? (
            <p className="chip !bg-yellow-500/15 !text-yellow-300">
              ⏱ Expires in {formatCountdown(file.expiresAt)} · {formatDateTime(file.expiresAt)}
            </p>
          ) : (
            <p className="chip !bg-emerald-500/15 !text-emerald-300">✓ No expiry</p>
          )}
        </div>

        {lostKey && (
          <div className="p-3 rounded-2xl bg-yellow-500/10 text-xs text-yellow-300 flex gap-2">
            <AlertTriangle size={16} className="flex-shrink-0" />
            This file was encrypted in another browser, so its secret key isn't here. Use the full link you copied when you uploaded it.
          </div>
        )}

        <div>
          <label htmlFor="share-link" className="label">Share Link</label>
          <div className="flex gap-2">
            <input id="share-link" type="text" readOnly value={url} onFocus={(e) => e.target.select()} className="input-field text-xs font-mono truncate" />
            <button type="button" onClick={handleCopy} disabled={lostKey} className="btn-primary flex-shrink-0 !px-4" aria-label="Copy link">
              {copied ? <Check size={16} className="text-green-300" /> : <Copy size={16} />}
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-2">
            {file.hasPassword ? 'Anyone with this link and the password can download the file.' : 'Anyone with this link can download the file — no login required.'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button type="button" onClick={() => toggle('qr')} disabled={lostKey} aria-expanded={panel === 'qr'} className="btn-secondary !px-3"><QrCode size={15} />QR code</button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`${file.originalName}\n${url}`)}`}
            target="_blank"
            rel="noreferrer"
            className={`btn-secondary !px-3 ${lostKey ? 'pointer-events-none opacity-50' : ''}`}
          >
            <MessageCircle size={15} />WhatsApp
          </a>
          {config.mail && !file.encrypted && (
            <button type="button" onClick={() => toggle('email')} aria-expanded={panel === 'email'} className="btn-secondary !px-3"><Mail size={15} />Email</button>
          )}
          <a href={url} target="_blank" rel="noreferrer" className="btn-secondary !px-3"><ExternalLink size={14} />Open</a>
        </div>

        {panel === 'qr' && (
          <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-white/5">
            <QRCodeCanvas id="share-qr" value={url} size={200} marginSize={2} className="rounded-xl" />
            <button type="button" onClick={saveQr} className="btn-text"><Download size={14} />Save image</button>
          </div>
        )}

        {panel === 'email' && (
          <form onSubmit={sendEmail} className="space-y-3 p-4 rounded-2xl bg-white/5">
            <Field label="Send to" type="email" required value={email.to} onChange={(e) => setEmail({ ...email, to: e.target.value })} placeholder="friend@example.com" />
            <Field label="Message (optional)" maxLength={500} value={email.message} onChange={(e) => setEmail({ ...email, message: e.target.value })} />
            <button type="submit" disabled={busy === 'email'} className="btn-primary w-full">{busy === 'email' ? <Spinner size="sm" /> : 'Send email'}</button>
          </form>
        )}

        <form onSubmit={save} className="space-y-4 pt-4 border-t border-vault-border/60">
          <p className="text-sm font-semibold text-white">Link settings</p>
          <div className="grid sm:grid-cols-2 gap-4">
            <Select label="Expires" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              <option value="keep">Keep as it is</option>
              {expiryOptionsFor(maxExpiryHours).map((o) => (
                <option key={o.label} value={o.hours ?? 'never'}>{o.hours ? `${o.label} from now` : o.label}</option>
              ))}
            </Select>
            <Field label="Download limit" type="number" min="1" placeholder="No limit" value={maxDownloads} onChange={(e) => setMaxDownloads(e.target.value)} />
            <Field
              label={file.hasPassword ? 'Change password' : 'Password'}
              type="text"
              autoComplete="off"
              minLength={4}
              maxLength={72}
              placeholder={file.hasPassword ? 'Password is on' : 'No password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Field label="Custom link name" placeholder="my-resume" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} />
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            {file.hasPassword && (
              <button type="button" disabled={!!busy} onClick={() => apply({ password: null }, 'Password removed')} className="btn-text">Remove password</button>
            )}
            <button type="button" onClick={newLink} disabled={!!busy} className="btn-text">
              {busy === 'link' ? <Spinner size="sm" /> : <RefreshCw size={14} />}
              New link
            </button>
            <button type="submit" disabled={!!busy} className="btn-primary">{busy === 'save' ? <Spinner size="sm" /> : 'Save'}</button>
          </div>
        </form>
      </div>
    </Modal>
  );
};

export default ShareDialog;
