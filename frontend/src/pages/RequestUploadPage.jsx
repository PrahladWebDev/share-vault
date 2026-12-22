import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, CloudUpload, XCircle } from 'lucide-react';
import { requestsAPI } from '../api/files';
import { formatBytes, formatDateTime, getErrorMessage } from '../utils/formatters';
import Field from '../components/ui/Field';
import Spinner from '../components/ui/Spinner';
import { PublicError, PublicLayout, PublicLoading } from '../components/share/PublicLayout';

const RequestUploadPage = () => {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [items, setItems] = useState([]);
  const [sending, setSending] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    requestsAPI
      .open(token)
      .then((r) => setInfo(r.data.data))
      .catch((err) => setError(getErrorMessage(err)));
  }, [token]);

  if (error) return <PublicError title="Request Closed" message={error} />;
  if (!info) return <PublicLoading />;

  const sent = items.filter((i) => i.status === 'done').length;
  const left = info.filesLeft - sent;

  const send = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length || sending) return;
    setSending(true);
    const batch = files.map((file, i) => {
      const tooBig = info.maxFileSize !== null && file.size > info.maxFileSize;
      const problem = tooBig ? `Too large. The limit is ${formatBytes(info.maxFileSize)}` : i >= left ? 'No space left in this request' : null;
      return { id: `${Date.now()}-${i}`, file, progress: 0, status: problem ? 'error' : 'pending', error: problem };
    });
    setItems((prev) => [...prev, ...batch]);
    const patch = (id, p) => setItems((prev) => prev.map((x) => (x.id === id ? { ...x, ...p } : x)));
    for (const item of batch.filter((b) => b.status === 'pending')) {
      patch(item.id, { status: 'sending' });
      try {
        await requestsAPI.send(token, item.file, name, (progress) => patch(item.id, { progress }));
        patch(item.id, { status: 'done' });
      } catch (err) {
        patch(item.id, { status: 'error', error: getErrorMessage(err) });
      }
    }
    setSending(false);
  };

  return (
    <PublicLayout>
      <div className="surface p-6 sm:p-8 animate-slide-up">
        <p className="text-sm text-brand-300 font-medium">{info.ownerName} is asking for files</p>
        <h1 className="text-2xl font-bold text-white tracking-tight mt-1 break-words">{info.title}</h1>
        {info.message && <p className="text-sm text-gray-300 mt-3 whitespace-pre-wrap break-words">{info.message}</p>}
        <p className="text-xs text-gray-500 mt-3">
          {left} more file{left !== 1 ? 's' : ''} can be sent · open until {formatDateTime(info.expiresAt)}
        </p>

        {left > 0 && (
          <>
            <Field label="Your name (optional)" className="mt-6" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <button
              type="button"
              disabled={sending}
              onClick={() => input.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); send(e.dataTransfer.files); }}
              className="mt-4 w-full border-2 border-dashed border-vault-border hover:border-brand-600/50 rounded-3xl p-8 text-center transition-colors disabled:opacity-60"
            >
              <CloudUpload className="h-10 w-10 text-gray-500 mx-auto mb-3" />
              <span className="block text-base font-medium text-white">Drop files here or click to choose</span>
              <span className="block text-xs text-gray-500 mt-1">
                {info.maxFileSize === null ? 'Any file type, any size' : `Up to ${formatBytes(info.maxFileSize)} each`} · they are sent right away
              </span>
            </button>
            <input ref={input} type="file" multiple className="hidden" onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
          </>
        )}

        {items.length > 0 && (
          <ul className="mt-5 space-y-2">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 p-3 rounded-2xl bg-white/5">
                {item.status === 'done' ? <CheckCircle2 className="h-5 w-5 text-emerald-400 flex-shrink-0" />
                  : item.status === 'error' ? <XCircle className="h-5 w-5 text-red-400 flex-shrink-0" />
                  : <Spinner size="sm" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-white truncate">{item.file.name}</p>
                  <p className={`text-xs ${item.status === 'error' ? 'text-red-300' : 'text-gray-500'}`}>
                    {item.status === 'done' ? 'Sent' : item.status === 'error' ? item.error : item.status === 'sending' ? `${item.progress}%` : 'Waiting'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PublicLayout>
  );
};

export default RequestUploadPage;
