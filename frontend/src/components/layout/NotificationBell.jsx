import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { miscAPI } from '../../api/misc';
import { formatRelativeTime } from '../../utils/formatters';

const NotificationBell = () => {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => miscAPI.getNotifications().then((r) => r.data.data),
    refetchInterval: 60000,
    staleTime: 0,
  });

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const unread = data?.unread || 0;
  const toggle = () => {
    if (!open && unread) {
      miscAPI.markNotificationsRead()
        .then(() => qc.setQueryData(['notifications'], (d) => d && { ...d, unread: 0 }))
        .catch(() => {});
    }
    setOpen(!open);
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="icon-btn relative">
        <Bell size={19} />
        {unread > 0 && (
          <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1.5rem)] max-h-96 overflow-y-auto bg-vault-panel border border-vault-border rounded-3xl shadow-2xl shadow-black/50 z-40 p-2 animate-fade-in">
          {!data?.items.length ? (
            <p className="text-sm text-gray-500 text-center py-8">No notifications yet</p>
          ) : data.items.map((n) => (
            <div key={n._id} className={`p-3 rounded-2xl ${n.read ? '' : 'bg-brand-600/10'}`}>
              <p className="text-sm font-medium text-white break-words">{n.title}{n.count > 1 ? ` (${n.count} times)` : ''}</p>
              {n.body && <p className="text-xs text-gray-400 mt-0.5 break-words">{n.body}</p>}
              <p className="text-[11px] text-gray-500 mt-1">{formatRelativeTime(n.updatedAt)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
