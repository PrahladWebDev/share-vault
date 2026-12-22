import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Flag } from 'lucide-react';
import toast from 'react-hot-toast';
import { adminAPI } from '../../api/admin';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import EmptyState from '../../components/ui/EmptyState';
import Pagination from '../../components/ui/Pagination';
import Select from '../../components/ui/Select';
import { formatDateTime, getErrorMessage } from '../../utils/formatters';

const REASONS = {
  malware: 'Virus or harmful file',
  copyright: 'Copyright',
  illegal: 'Illegal content',
  personal_info: 'Private information',
  spam: 'Spam or scam',
  other: 'Other',
};
const BADGE = { open: 'badge-yellow', dismissed: 'badge-blue', removed: 'badge-red' };

const AdminReportsPage = () => {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('open');
  const [target, setTarget] = useState(null);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['admin-reports', page, status],
    queryFn: () => adminAPI.getReports({ page, status }).then((r) => r.data),
    staleTime: 0,
  });
  const resolve = useMutation({
    mutationFn: ({ id, action }) => adminAPI.resolveReport(id, action),
    onSuccess: (res) => {
      toast.success(res.data.message);
      setTarget(null);
      qc.invalidateQueries({ queryKey: ['admin-reports'] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
  const reports = data?.data || [];

  return (
    <div className="page-container max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Reports</h1>
          <p className="text-gray-400 text-sm mt-0.5">Files that visitors reported</p>
        </div>
        <Select aria-label="Show" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-40">
          <option value="open">Open</option>
          <option value="all">All</option>
        </Select>
      </div>

      {isLoading ? <div className="skeleton h-28 rounded-3xl" /> : !reports.length ? (
        <EmptyState icon={Flag} title="Nothing to review" description="Reported files will show up here." />
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <div key={r._id} className="card !p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white break-all">{r.fileName}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {REASONS[r.reason]} · {formatDateTime(r.createdAt)} · uploaded by {r.owner?.email || 'deleted user'}
                  </p>
                </div>
                <span className={BADGE[r.status]}>{r.status}</span>
              </div>
              {r.details && <p className="text-sm text-gray-300 mt-3 whitespace-pre-wrap break-words">{r.details}</p>}
              {r.status === 'open' && (
                <div className="flex flex-wrap justify-end gap-2 mt-4">
                  <a href={`/share/${r.shareToken}`} target="_blank" rel="noreferrer" className="btn-text"><ExternalLink size={14} />Open file</a>
                  <button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r._id, action: 'dismiss' })} className="btn-secondary">Dismiss</button>
                  <button type="button" onClick={() => setTarget(r)} className="btn-danger">Remove file</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Pagination pagination={data?.pagination} onPageChange={setPage} />
      <ConfirmDialog
        isOpen={!!target}
        onClose={() => setTarget(null)}
        onConfirm={() => resolve.mutate({ id: target._id, action: 'remove' })}
        isLoading={resolve.isPending}
        title="Remove File"
        message={`Permanently delete "${target?.fileName}"? Its owner will be told.`}
        confirmLabel="Remove file"
      />
    </div>
  );
};

export default AdminReportsPage;
