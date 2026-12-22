import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Copy, Files, Folder, FolderPlus, Link2, Pencil, Search, Tag, Trash2, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { bundlesAPI, filesAPI } from '../../api/files';
import FileCard from '../../components/files/FileCard';
import ShareDialog from '../../components/files/ShareDialog';
import EditFileDialog from '../../components/files/EditFileDialog';
import StatsDialog from '../../components/files/StatsDialog';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Pagination from '../../components/ui/Pagination';
import EmptyState from '../../components/ui/EmptyState';
import Modal from '../../components/ui/Modal';
import Field from '../../components/ui/Field';
import Select from '../../components/ui/Select';
import Spinner from '../../components/ui/Spinner';
import { getErrorMessage } from '../../utils/formatters';
import { copyText } from '../../utils/share';

const SORTS = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
  ['name', 'Name'],
  ['largest', 'Largest first'],
  ['downloads', 'Most downloaded'],
  ['expiring', 'Expiring soon'],
];

const FolderDialog = ({ folder, onClose, onSaved }) => {
  const [name, setName] = useState(folder?.name || '');
  const mutation = useMutation({
    mutationFn: () => (folder ? filesAPI.renameFolder(folder._id, name) : filesAPI.createFolder(name)),
    onSuccess: (res) => {
      toast.success(res.data.message);
      onSaved();
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  return (
    <Modal isOpen onClose={onClose} title={folder ? 'Rename Folder' : 'New Folder'} size="sm">
      <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
        <Field label="Folder name" autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={mutation.isPending} className="btn-primary w-full">
          {mutation.isPending ? <Spinner size="sm" /> : 'Save'}
        </button>
      </form>
    </Modal>
  );
};

const BundleDialog = ({ ids, onClose }) => {
  const [title, setTitle] = useState('');
  const [password, setPassword] = useState('');
  const [url, setUrl] = useState(null);
  const mutation = useMutation({
    mutationFn: () => bundlesAPI.create({ ids, title, password: password || undefined }),
    onSuccess: (res) => setUrl(res.data.data.url),
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const copy = async () => ((await copyText(url)) ? toast.success('Link copied!') : toast.error('Could not copy the link'));

  return (
    <Modal isOpen onClose={onClose} title={`One link for ${ids.length} files`} size="sm">
      {url ? (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input readOnly aria-label="Link" value={url} onFocus={(e) => e.target.select()} className="input-field text-xs font-mono" />
            <button type="button" onClick={copy} aria-label="Copy link" className="btn-primary !px-4"><Copy size={16} /></button>
          </div>
          <p className="text-xs text-gray-500">
            Each file leaves this link when it expires. You can delete the link any time in <Link to="/links" className="text-brand-300">Links & Requests</Link>.
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }} className="space-y-4">
          <Field label="Title" placeholder="Shared files" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
          <Field label="Password (optional)" autoComplete="off" minLength={4} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="submit" disabled={mutation.isPending} className="btn-primary w-full">
            {mutation.isPending ? <Spinner size="sm" /> : 'Create link'}
          </button>
        </form>
      )}
    </Modal>
  );
};

const FolderPill = ({ active, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={`inline-flex items-center gap-2 h-9 px-4 rounded-full text-sm font-medium transition-colors ${
      active ? 'bg-brand-600 text-white' : 'bg-white/5 text-gray-300 hover:bg-white/10'
    }`}
  >
    {children}
  </button>
);

const MyFilesPage = () => {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [folder, setFolder] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('newest');
  const [selected, setSelected] = useState([]);
  const [dialog, setDialog] = useState(null); // { type, file | folder }
  const qc = useQueryClient();
  const close = () => setDialog(null);

  const { data, isLoading } = useQuery({
    queryKey: ['my-files', page, debouncedSearch, folder, tag, sort],
    queryFn: () =>
      filesAPI
        .getMyFiles({ page, limit: 12, search: debouncedSearch, folder: folder || undefined, tag: tag || undefined, sort })
        .then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: folders = [] } = useQuery({
    queryKey: ['folders'],
    queryFn: () => filesAPI.getFolders().then((r) => r.data.data.folders),
  });
  const { data: limit } = useQuery({
    queryKey: ['upload-limit'],
    queryFn: () => filesAPI.getUploadLimit().then((r) => r.data.data),
  });

  const refresh = () => {
    ['my-files', 'folders', 'dashboard-stats'].forEach((key) => qc.invalidateQueries({ queryKey: [key] }));
  };

  // Selection and page only make sense for the list that's on screen.
  useEffect(() => {
    setSelected([]);
    setPage(1);
  }, [debouncedSearch, folder, tag, sort]);

  const files = data?.data || [];
  const tags = data?.tags || [];
  const pagination = data?.pagination;

  // Deleting the last file on a page would otherwise leave an empty page.
  useEffect(() => {
    if (pagination && page > 1 && page > pagination.pages) setPage(Math.max(1, pagination.pages));
  }, [pagination, page]);

  const action = useMutation({
    mutationFn: (fn) => fn(),
    onSuccess: (res) => {
      toast.success(res.data.message);
      setSelected([]);
      close();
      refresh();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const searchTimeout = useRef(null);
  const handleSearchChange = (e) => {
    const val = e.target.value;
    setSearch(val);
    clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => setDebouncedSearch(val), 400);
  };

  const toggleSelect = (file) =>
    setSelected((prev) => (prev.includes(file._id) ? prev.filter((id) => id !== file._id) : [...prev, file._id]));

  const currentFolder = folders.find((f) => f._id === folder);
  const filtering = debouncedSearch || folder || tag;

  return (
    <div className="page-container">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">My Files</h1>
          <p className="text-gray-400 text-sm mt-1">
            {pagination?.total ?? 0} file{pagination?.total !== 1 ? 's' : ''} {filtering ? 'found' : 'in your vault'}
          </p>
        </div>
        <Link to="/upload" className="btn-primary">
          <Upload size={15} />
          Upload File
        </Link>
      </div>

      {/* Search + sort */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative group flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-500 transition-colors duration-200 group-focus-within:text-brand-300" />
          <input
            type="text"
            aria-label="Search files"
            placeholder="Search files..."
            value={search}
            onChange={handleSearchChange}
            className="input-field pl-12 rounded-full h-12 bg-vault-panel"
          />
        </div>
        <Select aria-label="Sort files" value={sort} onChange={(e) => setSort(e.target.value)} className="sm:w-52">
          {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </div>

      {/* Folders + tags */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <FolderPill active={!folder} onClick={() => setFolder('')}>All files</FolderPill>
        {folders.map((f) => (
          <FolderPill key={f._id} active={folder === f._id} onClick={() => setFolder(f._id)}>
            <Folder size={14} />
            {f.name}
            <span className="text-xs opacity-60">{f.fileCount}</span>
          </FolderPill>
        ))}
        <button type="button" onClick={() => setDialog({ type: 'folder' })} className="btn-text !min-h-[36px] !py-1">
          <FolderPlus size={15} />
          New folder
        </button>
        {currentFolder && (
          <>
            <button type="button" aria-label="Rename folder" title="Rename folder" onClick={() => setDialog({ type: 'folder', folder: currentFolder })} className="icon-btn !h-9 !w-9"><Pencil size={15} /></button>
            <button type="button" aria-label="Delete folder" title="Delete folder" onClick={() => setDialog({ type: 'delete-folder', folder: currentFolder })} className="icon-btn !h-9 !w-9"><Trash2 size={15} /></button>
          </>
        )}
        {(tags.length > 0 || tag) && (
          <Select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} className="ml-auto w-40">
            <option value="">All tags</option>
            {[...new Set([...tags, ...(tag ? [tag] : [])])].map((t) => <option key={t} value={t}>#{t}</option>)}
          </Select>
        )}
      </div>

      {/* Bulk actions */}
      {selected.length > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 mb-5 p-2 pl-5 rounded-3xl bg-vault-panel border border-brand-600/50 shadow-xl shadow-black/30 animate-slide-up">
          <span className="text-sm font-medium text-white mr-auto">{selected.length} selected</span>
          <button type="button" disabled={selected.length < 2} onClick={() => setDialog({ type: 'bundle' })} className="btn-text" title={selected.length < 2 ? 'Select 2 or more files' : undefined}><Link2 size={15} />One link</button>
          <button type="button" onClick={() => setDialog({ type: 'move' })} className="btn-text"><Folder size={15} />Move</button>
          <button type="button" onClick={() => setDialog({ type: 'tag' })} className="btn-text"><Tag size={15} />Tag</button>
          <button type="button" onClick={() => setDialog({ type: 'delete-many' })} className="btn-text !text-red-300 hover:!bg-red-500/10"><Trash2 size={15} />Delete</button>
          <button type="button" onClick={() => setSelected([])} aria-label="Clear selection" className="icon-btn"><X size={17} /></button>
        </div>
      )}

      {/* Files grid */}
      {isLoading ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array(6).fill(0).map((_, i) => (
            <div key={i} className="card space-y-3">
              <div className="flex gap-3">
                <div className="skeleton h-12 w-12 rounded-2xl" />
                <div className="flex-1">
                  <div className="skeleton h-4 w-full rounded mb-2" />
                  <div className="skeleton h-3 w-2/3 rounded" />
                </div>
              </div>
              <div className="skeleton h-8 w-full rounded" />
            </div>
          ))}
        </div>
      ) : files.length === 0 ? (
        <EmptyState
          icon={Files}
          title={filtering ? 'No files here' : 'No files yet'}
          description={filtering ? 'Try another search, folder or tag' : 'Upload your first file to see it here'}
          action={
            !filtering && (
              <Link to="/upload" className="btn-primary">
                <Upload size={14} />
                Upload File
              </Link>
            )
          }
        />
      ) : (
        <>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {files.map((file, idx) => (
              <FileCard
                key={file._id}
                file={file}
                index={idx}
                selected={selected.includes(file._id)}
                onSelect={toggleSelect}
                onTag={setTag}
                onDelete={(f) => setDialog({ type: 'delete', file: f })}
                onShare={(f) => setDialog({ type: 'share', file: f })}
                onEdit={(f) => setDialog({ type: 'edit', file: f })}
                onStats={(f) => setDialog({ type: 'stats', file: f })}
              />
            ))}
          </div>
          <Pagination pagination={pagination} onPageChange={(p) => { setPage(p); setSelected([]); }} />
        </>
      )}

      {dialog?.type === 'share' && <ShareDialog file={dialog.file} maxExpiryHours={limit?.maxExpiryHours} onClose={close} />}
      {dialog?.type === 'edit' && <EditFileDialog file={dialog.file} folders={folders} onClose={close} />}
      {dialog?.type === 'stats' && <StatsDialog file={dialog.file} onClose={close} />}
      {dialog?.type === 'folder' && <FolderDialog folder={dialog.folder} onClose={close} onSaved={refresh} />}
      {dialog?.type === 'bundle' && <BundleDialog ids={selected} onClose={close} />}

      {dialog?.type === 'move' && (
        <Modal isOpen onClose={close} title={`Move ${selected.length} file${selected.length !== 1 ? 's' : ''}`} size="sm">
          <div className="space-y-2">
            {[{ _id: null, name: 'No folder' }, ...folders].map((f) => (
              <button
                key={f._id || 'none'}
                type="button"
                disabled={action.isPending}
                onClick={() => action.mutate(() => filesAPI.bulk({ ids: selected, action: 'move', folder: f._id }))}
                className="flex items-center gap-3 w-full h-12 px-4 rounded-2xl text-sm text-gray-200 bg-white/5 hover:bg-white/10 transition-colors"
              >
                <Folder size={16} />
                {f.name}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {dialog?.type === 'tag' && (
        <Modal isOpen onClose={close} title="Add tags" size="sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.target).get('tags').split(',');
              action.mutate(() => filesAPI.bulk({ ids: selected, action: 'tag', tags: value }));
            }}
            className="space-y-4"
          >
            <Field label="Tags" name="tags" autoFocus required placeholder="work, invoice" hint="Separate tags with commas" />
            <button type="submit" disabled={action.isPending} className="btn-primary w-full">Add tags</button>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        isOpen={dialog?.type === 'delete'}
        onClose={close}
        onConfirm={() => action.mutate(() => filesAPI.deleteFile(dialog.file._id))}
        isLoading={action.isPending}
        title="Delete File"
        message={`Are you sure you want to delete "${dialog?.file?.originalName}"? This cannot be undone.`}
        confirmLabel="Delete"
      />
      <ConfirmDialog
        isOpen={dialog?.type === 'delete-many'}
        onClose={close}
        onConfirm={() => action.mutate(() => filesAPI.bulk({ ids: selected, action: 'delete' }))}
        isLoading={action.isPending}
        title={`Delete ${selected.length} file${selected.length !== 1 ? 's' : ''}`}
        message="Their links will stop working. This cannot be undone."
        confirmLabel="Delete"
      />
      <ConfirmDialog
        isOpen={dialog?.type === 'delete-folder'}
        onClose={close}
        onConfirm={() => action.mutate(async () => {
          const res = await filesAPI.deleteFolder(dialog.folder._id);
          setFolder('');
          return res;
        })}
        isLoading={action.isPending}
        title="Delete Folder"
        message={`Delete "${dialog?.folder?.name}"? The files inside are kept.`}
        confirmLabel="Delete"
      />
    </div>
  );
};

export default MyFilesPage;
