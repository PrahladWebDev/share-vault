import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, ExternalLink } from 'lucide-react';
import { bundlesAPI, filesAPI } from '../api/files';
import { formatBytes, getMimeIcon } from '../utils/formatters';
import { PasswordGate, PublicError, PublicLayout, PublicLoading } from '../components/share/PublicLayout';

const BundlePage = () => {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [accessKey, setAccessKey] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback((key) => {
    bundlesAPI
      .open(token, key)
      .then((res) => {
        setAccessKey(key || null);
        setInfo(res.data.data);
      })
      .catch((err) => setError(err.response?.data?.message || 'This link does not work'));
  }, [token]);

  useEffect(() => { load(); }, [load]);

  if (error) return <PublicError title="Files Not Available" message={error} />;
  if (!info) return <PublicLoading />;
  if (info.locked) {
    return (
      <PasswordGate
        unlock={(password) => bundlesAPI.unlock(token, password).then((r) => r.data.data.key)}
        onUnlocked={load}
      />
    );
  }

  return (
    <PublicLayout wide>
      <div className="surface p-6 sm:p-8 animate-slide-up">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-white tracking-tight break-words">{info.title}</h1>
            <p className="text-sm text-gray-400 mt-1">
              {info.files.length} file{info.files.length !== 1 ? 's' : ''} · {formatBytes(info.totalSize)} · shared by {info.ownerName}
            </p>
          </div>
          <a href={bundlesAPI.getZipUrl(token, accessKey)} className="btn-primary min-h-[48px] flex-shrink-0">
            <Download size={18} />
            Download all (.zip)
          </a>
        </div>

        <ul className="space-y-2">
          {info.files.map((file) => (
            <li key={file.shareToken} className="flex items-center gap-3 p-3 rounded-2xl bg-white/5">
              {file.hasThumb ? (
                <img src={filesAPI.getThumbUrl(file.shareToken)} alt="" loading="lazy" className="h-12 w-12 rounded-xl object-cover flex-shrink-0" />
              ) : (
                <span className="h-12 w-12 rounded-xl bg-white/5 flex items-center justify-center text-xl flex-shrink-0">{getMimeIcon(file.mimeType)}</span>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate" title={file.originalName}>{file.originalName}</p>
                <p className="text-xs text-gray-500">{formatBytes(file.size)}</p>
              </div>
              <a href={`/share/${file.shareToken}`} target="_blank" rel="noreferrer" aria-label={`Open ${file.originalName}`} title="Open" className="icon-btn">
                <ExternalLink size={17} />
              </a>
              <a href={filesAPI.getDownloadUrl(file.shareToken)} aria-label={`Download ${file.originalName}`} title="Download" className="icon-btn">
                <Download size={17} />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </PublicLayout>
  );
};

export default BundlePage;
