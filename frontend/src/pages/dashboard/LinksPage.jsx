import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Inbox, Link2, Lock, Plus, Trash2, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { bundlesAPI, requestsAPI } from '../../api/files';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import Field from '../../components/ui/Field';
import Modal from '../../components/ui/Modal';
import Select from '../../components/ui/Select';
import Spinner from '../../components/ui/Spinner';
import { formatDate, formatDateTime, getErrorMessage } from '../../utils/formatters';
import { copyText } from '../../utils/share';

const copy = async (url) => ((await copyText(url)) ? toast.success('Link copied!') : toast.error('Could not copy the link'));

const NewRequestDialog = ({ onClose }) => {
  const [form, setForm] = useState({ title: '', message: '', days: '7', maxFiles: '10' });
  const [url, setUrl] = useState(null);
  const qc = useQueryClient();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const mutation = useMutation({
    mutationFn: () => requestsAPI.create({ ...form, days: Number(form.days), maxFiles: Number(form.maxFiles) }),
    onSuccess: (res) => {
      setUrl(res.data.data.url);
      qc.invalidateQueries({ queryKey: ['requests'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <Modal isOpen onClose={onClose} title={url ? 'Request link ready' : 'Request files'} size="sm">
      {url ? (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input readOnly aria-label="Request link" value={url} onFocus={(e) => e.target.select()} className="input-field text-xs font-mono" />
            <button type="button" onClick={() => copy(url)} aria-label="Copy link" className="btn-primary !px-4"><Copy size={16} /></button>
          </div>
          <p className="text-xs text-gray-500">Anyone with this link can send you files. They don't need an account.</p>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
          <Field label="What do you need?" required maxLength={100} placeholder="Wedding photos" value={form.title} onChange={set('title')} />
          <Field label="Message (optional)" maxLength={500} value={form.message} onChange={set('message')} />
          <div className="grid grid-cols-2 gap-4">
            <Field label="Max files" type="number" min="1" max="100" value={form.maxFiles} onChange={set('maxFiles')} />
            <Select label="Open for" value={form.days} onChange={set('days')}>
              {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}
            </Select>
          </div>
          <button type="submit" disabled={mutation.isPending} className="btn-primary w-full">
            {mutation.isPending ? <Spinner size="sm" /> : 'Create link'}
          </button>
        </form>
      )}
    </Modal>
  );
};

const Row = ({ icon: Icon, title, sub, badge, children }) => (
  <div className="card !p-4 flex items-center gap-3">
    <span className="h-11 w-11 rounded-2xl bg-brand-600/15 text-brand-300 flex items-center justify-center flex-shrink-0"><Icon size={19} /></span>
    <div className="flex-1 min-w-0">
      <p className="text-sm font-medium text-white truncate">{title} {badge}</p>
      <p className="text-xs text-gray-500 mt-0.5">{sub}</p>
    </div>
    {children}
  </div>
);

const LinksPage = () => {
  const [creating, setCreating] = useState(false);
  const [target, setTarget] = useState(null);
  const qc = useQueryClient();
  const requests = useQuery({ queryKey: ['requests'], queryFn: () => requestsAPI.list().then((r) => r.data.data.requests) });
  const bundles = useQuery({ queryKey: ['bundles'], staleTime: 0, queryFn: () => bundlesAPI.list().then((r) => r.data.data.bundles) });

  const remove = useMutation({
    mutationFn: ({ type, item }) => (type === 'request' ? requestsAPI.close(item._id) : bundlesAPI.remove(item._id)),
    onSuccess: (res) => {
      toast.success(res.data.message);
      setTarget(null);
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['bundles'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const isOpen = (r) => r.isActive && new Date(r.expiresAt) > new Date();

  return (
    <div className="page-container max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Links & Requests</h1>
          <p className="text-gray-400 text-sm mt-1">Collect files from other people, and manage links to several files</p>
        </div>
        <button type="button" onClick={() => setCreating(true)} className="btn-primary"><Plus size={16} />Request files</button>
      </div>

      <h2 className="section-title mb-3">File requests</h2>
      <div className="space-y-3 mb-10">
        {requests.isLoading ? <div className="skeleton h-20 rounded-3xl" /> : !requests.data?.length ? (
          <EmptyState icon={Inbox} title="No requests yet" description="Make a link and anyone can send you files, without an account." />
        ) : requests.data.map((r) => (
          <Row
            key={r._id}
            icon={Inbox}
            title={r.title}
            badge={!isOpen(r) && <span className="badge badge-red ml-1">Closed</span>}
            sub={`${r.receivedCount} of ${r.maxFiles} files received · ${isOpen(r) ? 'open until' : 'ended'} ${formatDateTime(r.expiresAt)}`}
          >
            {isOpen(r) && (
              <>
                <button type="button" onClick={() => copy(r.url)} aria-label="Copy link" title="Copy link" className="icon-btn"><Copy size={17} /></button>
                <button type="button" onClick={() => setTarget({ type: 'request', item: r })} aria-label="Close request" title="Close request" className="icon-btn"><XCircle size={17} /></button>
              </>
            )}
          </Row>
        ))}
      </div>

      <h2 className="section-title mb-3">Links to several files</h2>
      <div className="space-y-3">
        {bundles.isLoading ? <div className="skeleton h-20 rounded-3xl" /> : !bundles.data?.length ? (
          <EmptyState icon={Link2} title="No links yet" description="In My Files, tick two or more files and choose “One link”." />
        ) : bundles.data.map((b) => (
          <Row
            key={b._id}
            icon={b.hasPassword ? Lock : Link2}
            title={b.title}
            sub={`${b.fileCount} file${b.fileCount !== 1 ? 's' : ''} · ${b.downloadCount} zip download${b.downloadCount !== 1 ? 's' : ''} · made ${formatDate(b.createdAt)}`}
          >
            <button type="button" onClick={() => copy(b.url)} aria-label="Copy link" title="Copy link" className="icon-btn"><Copy size={17} /></button>
            <button type="button" onClick={() => setTarget({ type: 'bundle', item: b })} aria-label="Delete link" title="Delete link" className="icon-btn"><Trash2 size={17} /></button>
          </Row>
        ))}
      </div>

      {creating && <NewRequestDialog onClose={() => setCreating(false)} />}
      <ConfirmDialog
        isOpen={!!target}
        onClose={() => setTarget(null)}
        onConfirm={() => remove.mutate(target)}
        isLoading={remove.isPending}
        title={target?.type === 'request' ? 'Close Request' : 'Delete Link'}
        message={target?.type === 'request' ? 'Nobody will be able to send more files. Files you received are kept.' : 'The link will stop working. The files are kept.'}
        confirmLabel={target?.type === 'request' ? 'Close request' : 'Delete link'}
      />
    </div>
  );
};

export default LinksPage;
