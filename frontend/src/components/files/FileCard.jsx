import { useState } from 'react';
import {
  Download,
  Trash2,
  Share2,
  Clock,
  Copy,
  Check,
  Eye,
  Pencil,
  BarChart3,
  Lock,
  ShieldCheck,
  Inbox,
} from 'lucide-react';

import {
  formatBytes,
  formatCountdown,
  formatRelativeTime,
  getMimeIcon,
  truncateFilename,
} from '../../utils/formatters';

import { filesAPI } from '../../api/files';
import { copyText, missingKey, shareUrlFor } from '../../utils/share';
import toast from 'react-hot-toast';
import FileTypeBackdrop from './FileTypeBackdrop';

// Tinted tile background per file type — mirrors the switch in getMimeIcon
// so the icon sits on a color that hints at the file type at a glance.
const getTileClasses = (mimeType) => {
  if (!mimeType) return 'bg-white/5';
  if (mimeType.startsWith('image/')) return 'bg-purple-500/10';
  if (mimeType.startsWith('video/')) return 'bg-blue-500/10';
  if (mimeType.startsWith('audio/')) return 'bg-pink-500/10';
  if (mimeType.includes('pdf')) return 'bg-red-500/10';
  if (mimeType.includes('zip') || mimeType.includes('rar') || mimeType.includes('tar')) return 'bg-yellow-500/10';
  if (mimeType.includes('word') || mimeType.includes('document')) return 'bg-blue-400/10';
  if (mimeType.includes('excel') || mimeType.includes('spreadsheet')) return 'bg-emerald-500/10';
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return 'bg-orange-500/10';
  return 'bg-white/5';
};

const ActionButton = ({ onClick, href, icon: Icon, label, tone = 'default' }) => {
  const toneClasses =
    tone === 'danger'
      ? 'text-gray-500 hover:text-red-300 hover:bg-red-500/10'
      : tone === 'success'
      ? 'text-emerald-300 hover:bg-emerald-500/10'
      : 'text-gray-400 hover:text-white hover:bg-white/10';

  const className = `h-9 w-9 inline-flex items-center justify-center rounded-full transition-all duration-200 active:scale-95 flex-shrink-0 ${toneClasses}`;

  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" title={label} aria-label={label} className={className}>
        <Icon size={17} />
      </a>
    );
  }

  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className={className}>
      <Icon size={17} />
    </button>
  );
};

const STATUS = {
  processing: ['Processing…', 'text-brand-200 bg-brand-600/15'],
  rejected: ['Blocked', 'text-red-300 bg-red-500/15'],
  failed: ['Failed', 'text-red-300 bg-red-500/15'],
};

const Chip = ({ icon: Icon, className = 'text-gray-400 bg-white/5', title, children }) => (
  <span title={title} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium max-w-full ${className}`}>
    {Icon && <Icon size={10} className="flex-shrink-0" />}
    <span className="truncate">{children}</span>
  </span>
);

const FileCard = ({ file, onDelete, onShare, onEdit, onStats, onTag, selected, onSelect, isAdmin = false, index = 0 }) => {
  const [copied, setCopied] = useState(false);

  const ready = !file.status || file.status === 'ready';
  const shareUrl = ready ? shareUrlFor(file) : null;

  const viewable = shareUrl && file.isViewable;

  const handleCopyLink = async () => {
    if (!shareUrl) return;

    if (missingKey(file)) {
      toast.error('This file was encrypted in another browser. Use the full link you copied when uploading');
      return;
    }
    if (!(await copyText(shareUrl))) {
      toast.error('Failed to copy link');
      return;
    }
    setCopied(true);
    toast.success('Link copied!');
    setTimeout(() => setCopied(false), 2000);
  };

  const countdown = formatCountdown(file.expiresAt);
  const isExpiringSoon =
    file.expiresAt &&
    new Date(file.expiresAt) - new Date() < 2 * 60 * 60 * 1000;

  return (
    <div
      className={`card group relative min-w-0 overflow-hidden animate-slide-up transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-black/30 hover:border-brand-600/40 ${selected ? '!border-brand-500 !bg-brand-600/10' : ''}`}
      style={{ animationDelay: `${Math.min(index, 10) * 40}ms`, animationFillMode: 'backwards' }}
    >
      <FileTypeBackdrop name={file.originalName} mimeType={file.mimeType} />

      {/* ================= FILE INFO ================= */}
      <div className="relative flex items-start gap-3 min-w-0">
        {/* File Icon tile */}
        <div
          className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl flex-shrink-0 transition-transform duration-300 group-hover:scale-105 ${getTileClasses(file.mimeType)}`}
        >
          {file.hasThumb ? (
            <img
              src={filesAPI.getThumbUrl(file.shareToken, file.ownerKey)}
              alt=""
              loading="lazy"
              className="h-full w-full rounded-2xl object-cover"
            />
          ) : (
            getMimeIcon(file.mimeType)
          )}
        </div>

        {/* File Details */}
        <div className="flex-1 min-w-0 overflow-hidden">
          {/* Filename */}
          <div className="flex items-center gap-2 min-w-0">
            <p
              className="text-sm font-semibold text-white truncate min-w-0 flex-1"
              title={file.originalName}
            >
              {truncateFilename(file.originalName, 32)}
            </p>
            {onSelect && (
              <input
                type="checkbox"
                checked={!!selected}
                onChange={() => onSelect(file)}
                aria-label={`Select ${file.originalName}`}
                className="h-4 w-4 flex-shrink-0 cursor-pointer accent-brand-500"
              />
            )}
          </div>

          {/* Size + Uploaded Time */}
          <div className="flex items-center gap-2 mt-1 min-w-0">
            <span className="text-xs text-gray-500 font-mono flex-shrink-0">
              {formatBytes(file.size)}
            </span>
            <span className="text-vault-border flex-shrink-0">•</span>
            <span className="text-xs text-gray-500 truncate">
              {formatRelativeTime(file.uploadedAt)}
            </span>
          </div>

          {/* Admin Owner */}
          {isAdmin && file.owner && (
            <p
              className="text-xs text-gray-600 mt-1 truncate"
              title={file.owner.name || file.owner.email}
            >
              Owner: {file.owner.name || file.owner.email}
            </p>
          )}
        </div>
      </div>

      {/* ================= META CHIPS ================= */}
      <div className="relative flex items-center flex-wrap gap-1.5 mt-3">
        {file.expiresAt && (
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors duration-300 ${
              isExpiringSoon
                ? 'text-yellow-300 bg-yellow-500/15'
                : 'text-gray-400 bg-white/5'
            }`}
          >
            <Clock size={10} className="flex-shrink-0" />
            {countdown === 'Expired' ? 'Expired' : countdown}
          </span>
        )}

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-gray-400 bg-white/5">
          <Download size={10} className="flex-shrink-0" />
          {file.downloadCount || 0}
          {file.maxDownloads ? ` / ${file.maxDownloads}` : ''}
        </span>
        {STATUS[file.status] && (
          <Chip className={STATUS[file.status][1]} title={file.statusMessage || undefined}>{STATUS[file.status][0]}</Chip>
        )}
        {file.hasPassword && <Chip icon={Lock}>Password</Chip>}
        {file.encrypted && <Chip icon={ShieldCheck} className="text-emerald-300 bg-emerald-500/15">Encrypted</Chip>}
        {file.fileRequest && <Chip icon={Inbox}>From {file.uploaderName || 'a request'}</Chip>}
        {(file.tags || []).map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => onTag?.(tag)}
            className="px-2.5 py-1 rounded-full text-[11px] font-medium text-brand-200 bg-brand-600/15 hover:bg-brand-600/30 transition-colors"
          >
            #{tag}
          </button>
        ))}
      </div>

      {/* ================= ACTIONS ================= */}
      <div className="relative flex items-center justify-between mt-3 pt-2 border-t border-vault-border/60">
        <div className="flex items-center flex-wrap">
          {shareUrl && (
            <ActionButton
              onClick={handleCopyLink}
              icon={copied ? Check : Copy}
              label={copied ? 'Copied' : 'Copy link'}
              tone={copied ? 'success' : 'default'}
            />
          )}

          {onShare && shareUrl && (
            <ActionButton onClick={() => onShare(file)} icon={Share2} label="Share" />
          )}

          {viewable && (
            <ActionButton
              href={filesAPI.getOpenUrl(file.shareToken, file.mimeType, file.ownerKey)}
              icon={Eye}
              label="View"
            />
          )}

          {onStats && ready && <ActionButton onClick={() => onStats(file)} icon={BarChart3} label="Stats" />}
          {onEdit && <ActionButton onClick={() => onEdit(file)} icon={Pencil} label="Rename, folder and tags" />}
        </div>

        <ActionButton onClick={() => onDelete(file)} icon={Trash2} label="Delete" tone="danger" />
      </div>
    </div>
  );
};

export default FileCard;
