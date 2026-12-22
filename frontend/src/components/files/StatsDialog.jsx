import { useQuery } from '@tanstack/react-query';
import Modal from '../ui/Modal';
import Spinner from '../ui/Spinner';
import { filesAPI } from '../../api/files';
import { formatRelativeTime } from '../../utils/formatters';

const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const Breakdown = ({ title, rows }) => {
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <div>
      <p className="text-xs font-semibold text-gray-400 mb-2">{title}</p>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r._id}>
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-gray-200 truncate">{r._id}</span>
              <span className="text-gray-400 tabular-nums">{r.count}</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/5 mt-1">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${(r.count / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

const StatsDialog = ({ file, onClose }) => {
  const { data, isLoading } = useQuery({
    queryKey: ['file-stats', file._id],
    queryFn: () => filesAPI.getAnalytics(file._id).then((r) => r.data.data),
    staleTime: 0,
  });

  const counts = Object.fromEntries((data?.byDay || []).map((d) => [d._id, d.count]));
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    return { label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), count: counts[dayKey(d)] || 0 };
  });
  const max = Math.max(...days.map((d) => d.count), 1);

  return (
    <Modal isOpen onClose={onClose} title="Link Stats" size="md">
      <p className="text-sm text-gray-400 break-all -mt-3 mb-5">{file.originalName}</p>
      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : !data ? (
        <p className="text-sm text-gray-400 text-center py-8">Could not load the stats. Please try again.</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="p-3 bg-brand-600/10 rounded-2xl">
              <p className="text-2xl font-bold text-white">
                {data.downloads}{data.maxDownloads ? <span className="text-sm text-gray-400"> of {data.maxDownloads}</span> : null}
              </p>
              <p className="text-xs text-gray-400">Downloads</p>
            </div>
            <div className="p-3 bg-brand-600/10 rounded-2xl">
              <p className="text-2xl font-bold text-white">{data.views}</p>
              <p className="text-xs text-gray-400">Previews</p>
            </div>
          </div>

          {data.recent.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-4">No visits recorded yet. They show up here after someone opens your link.</p>
          ) : (
            <>
              <div>
                <p className="text-xs font-semibold text-gray-400 mb-2">Downloads and previews, last 14 days</p>
                <div className="flex items-end gap-1 h-24" role="img" aria-label={days.map((d) => `${d.label}: ${d.count}`).join(', ')}>
                  {days.map((d) => (
                    <div key={d.label} className="flex-1 h-full flex items-end" title={`${d.label}: ${d.count}`}>
                      <div className={`w-full rounded-t ${d.count ? 'bg-brand-500' : 'bg-white/5'}`} style={{ height: d.count ? `${Math.max(6, (d.count / max) * 100)}%` : '3px' }} />
                    </div>
                  ))}
                </div>
                <div className="flex justify-between text-[11px] text-gray-500 mt-1.5">
                  <span>{days[0].label}</span>
                  <span>{days[13].label}</span>
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-5">
                <Breakdown title="Country" rows={data.countries} />
                <Breakdown title="Device" rows={data.devices} />
                <Breakdown title="Browser" rows={data.browsers} />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-400 mb-2">Latest</p>
                <ul className="text-xs text-gray-400 divide-y divide-vault-border/60">
                  {data.recent.map((r, i) => (
                    <li key={i} className="flex justify-between gap-3 py-2">
                      <span className="truncate">{r.kind === 'view' ? 'Preview' : 'Download'} · {r.country} · {r.browser} on {r.device}</span>
                      <span className="flex-shrink-0 text-gray-500">{formatRelativeTime(r.at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
};

export default StatsDialog;
