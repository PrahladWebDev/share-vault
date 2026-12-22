import { useState } from 'react';
import toast from 'react-hot-toast';
import { Shield, User } from 'lucide-react';
import { authAPI } from '../../api/auth';
import { useConfig } from '../../api/misc';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../utils/formatters';
import Spinner from '../ui/Spinner';
import TextField from '../ui/TextField';
import Toggle from '../ui/Toggle';
import SectionHeader from './SectionHeader';

const ProfileSettings = () => {
  const { user, updateUser } = useAuth();
  const { mail } = useConfig();
  const [name, setName] = useState(user?.name || '');
  const [busy, setBusy] = useState(false);

  const save = async (changes) => {
    setBusy(true);
    try {
      const res = await authAPI.updateMe(changes);
      updateUser(res.data.data.user);
      toast.success('Saved');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    try {
      const res = await authAPI.resendVerification();
      toast.success(res.data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="card !p-6 mb-5">
      <SectionHeader icon={User} title="Profile" subtitle="Your account details" />
      <form onSubmit={(e) => { e.preventDefault(); save({ name }); }} className="grid sm:grid-cols-2 gap-5">
        <TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label="Email address"
          type="email"
          value={user?.email || ''}
          readOnly
          helper={user?.emailVerified ? '✓ Verified' : undefined}
        />
        <TextField
          label="Role"
          value={user?.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : ''}
          leading={<Shield size={18} className="text-brand-300" />}
          readOnly
        />
        <TextField
          label="Member since"
          value={user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
          readOnly
        />
        {name.trim() !== user?.name && (
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" disabled={busy} className="btn-primary">{busy ? <Spinner size="sm" /> : 'Save name'}</button>
          </div>
        )}
      </form>

      {mail && !user?.emailVerified && (
        <div className="mt-5 p-4 rounded-2xl bg-yellow-500/10 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-yellow-300">Your email isn't verified yet. You need this to email links and get alerts.</p>
          <button type="button" onClick={resend} className="btn-secondary">Send link</button>
        </div>
      )}
      {mail && user?.emailVerified && (
        <div className="mt-6 pt-5 border-t border-vault-border/60">
          <Toggle
            checked={!!user.emailOnDownload}
            disabled={busy}
            onChange={(v) => save({ emailOnDownload: v })}
            label="Email me when my files are downloaded"
            description="At most one email per file every hour"
          />
        </div>
      )}
    </div>
  );
};

export default ProfileSettings;
