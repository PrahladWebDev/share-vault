import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, MonitorSmartphone, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { authAPI } from '../../api/auth';
import { useConfig } from '../../api/misc';
import { useAuth } from '../../context/AuthContext';
import { formatRelativeTime, getErrorMessage } from '../../utils/formatters';
import { copyText } from '../../utils/share';
import GoogleButton from '../auth/GoogleButton';
import Field from '../ui/Field';
import Modal from '../ui/Modal';
import Spinner from '../ui/Spinner';
import SectionHeader from './SectionHeader';

const TwoFactorDialog = ({ setup, onClose, onEnabled }) => {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(null);
  const enable = useMutation({
    mutationFn: () => authAPI.enableTwoFactor(code),
    onSuccess: (res) => {
      setRecovery(res.data.data.recoveryCodes);
      onEnabled();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (recovery) {
    return (
      <Modal isOpen onClose={onClose} title="Save your recovery codes" size="sm">
        <p className="text-sm text-gray-400 mb-4">
          If you lose your phone, each code signs you in once. They won't be shown again.
        </p>
        <div className="grid grid-cols-2 gap-2 p-4 rounded-2xl bg-vault-dark/60 font-mono text-sm text-white text-center">
          {recovery.map((c) => <span key={c}>{c}</span>)}
        </div>
        <div className="flex gap-2 mt-5">
          <button type="button" onClick={async () => ((await copyText(recovery.join('\n'))) ? toast.success('Copied') : toast.error('Could not copy'))} className="btn-secondary flex-1"><Copy size={15} />Copy</button>
          <button type="button" onClick={onClose} className="btn-primary flex-1">I saved them</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal isOpen onClose={onClose} title="Set up two-factor" size="sm">
      <form onSubmit={(e) => { e.preventDefault(); enable.mutate(); }} className="space-y-4">
        <p className="text-sm text-gray-400">Scan this with Google Authenticator, Authy or a similar app, then type the 6-digit code it shows.</p>
        <div className="flex justify-center"><QRCodeCanvas value={setup.otpauthUrl} size={180} marginSize={2} className="rounded-xl" /></div>
        <p className="text-xs text-gray-500 text-center break-all">Can't scan? Enter this key: <span className="font-mono text-gray-300">{setup.secret}</span></p>
        <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
        <button type="submit" disabled={enable.isPending || code.length !== 6} className="btn-primary w-full">{enable.isPending ? <Spinner size="sm" /> : 'Turn on'}</button>
      </form>
    </Modal>
  );
};

const SecuritySettings = () => {
  const { user, updateUser } = useAuth();
  const { googleClientId } = useConfig();
  const [setup, setSetup] = useState(null);
  const [turningOff, setTurningOff] = useState(false);
  const [code, setCode] = useState('');
  const qc = useQueryClient();
  const onError = (err) => toast.error(getErrorMessage(err));

  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ['sessions'],
    staleTime: 0,
    queryFn: () => authAPI.getSessions().then((r) => r.data.data.sessions),
  });
  const revoke = useMutation({
    mutationFn: (id) => (id ? authAPI.revokeSession(id) : authAPI.revokeOtherSessions()),
    onSuccess: (res) => {
      toast.success(res.data.message);
      qc.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError,
  });
  const start = useMutation({
    mutationFn: () => authAPI.setupTwoFactor(),
    onSuccess: (res) => setSetup(res.data.data),
    onError,
  });
  const disable = useMutation({
    mutationFn: () => authAPI.disableTwoFactor(code),
    onSuccess: (res) => {
      toast.success(res.data.message);
      updateUser({ ...user, twoFactorEnabled: false });
      setTurningOff(false);
      setCode('');
    },
    onError,
  });
  const connect = async (credential) => {
    try {
      const res = await authAPI.googleConnect(credential);
      updateUser(res.data.data.user);
      toast.success('Google account connected');
    } catch (err) {
      onError(err);
    }
  };

  return (
    <>
      <div className="card !p-6 mt-5">
        <SectionHeader icon={ShieldCheck} title="Two-factor authentication" subtitle="Ask for a code from your phone when signing in" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={`badge ${user?.twoFactorEnabled ? 'badge-green' : 'badge-yellow'}`}>{user?.twoFactorEnabled ? 'On' : 'Off'}</span>
          {user?.twoFactorEnabled
            ? <button type="button" onClick={() => setTurningOff(true)} className="btn-text">Turn off</button>
            : <button type="button" onClick={() => start.mutate()} disabled={start.isPending} className="btn-primary">{start.isPending ? <Spinner size="sm" /> : 'Set up'}</button>}
        </div>
        {googleClientId && (
          <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-5 border-t border-vault-border/60">
            <div>
              <p className="text-sm font-medium text-gray-200">Google account</p>
              <p className="text-xs text-gray-500">Sign in without a password</p>
            </div>
            {user?.googleId ? <span className="badge badge-green">Connected</span> : <GoogleButton onCredential={connect} />}
          </div>
        )}
      </div>

      <div className="card !p-6 mt-5">
        <SectionHeader icon={MonitorSmartphone} title="Your devices" subtitle="Where you are signed in" />
        {isLoading ? <Spinner /> : (
          <ul className="space-y-2">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/5">
                <div className="min-w-0">
                  <p className="text-sm text-white">{s.device} {s.current && <span className="badge badge-green ml-1">This device</span>}</p>
                  <p className="text-xs text-gray-500 truncate">{s.ip} · active {formatRelativeTime(s.lastUsedAt)}</p>
                </div>
                {!s.current && <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate(s.id)} className="btn-text">Sign out</button>}
              </li>
            ))}
          </ul>
        )}
        {sessions.length > 1 && (
          <div className="flex justify-end mt-4">
            <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate(null)} className="btn-secondary">Sign out all other devices</button>
          </div>
        )}
      </div>

      {setup && <TwoFactorDialog setup={setup} onClose={() => setSetup(null)} onEnabled={() => updateUser({ ...user, twoFactorEnabled: true })} />}
      {turningOff && (
        <Modal isOpen onClose={() => setTurningOff(false)} title="Turn off two-factor" size="sm">
          <form onSubmit={(e) => { e.preventDefault(); disable.mutate(); }} className="space-y-4">
            <Field label="Code from your app, or a recovery code" autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
            <button type="submit" disabled={disable.isPending || !code} className="btn-danger w-full">{disable.isPending ? <Spinner size="sm" /> : 'Turn off'}</button>
          </form>
        </Modal>
      )}
    </>
  );
};

export default SecuritySettings;
