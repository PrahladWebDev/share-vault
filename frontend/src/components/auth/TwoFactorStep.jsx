import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getErrorMessage } from '../../utils/formatters';
import AuthShell from './AuthShell';
import TextField from '../ui/TextField';
import Spinner from '../ui/Spinner';

const TwoFactorStep = ({ pendingToken, onDone, onCancel }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { loginTwoFactor } = useAuth();

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await loginTwoFactor(pendingToken, code));
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell icon={ShieldCheck} title="Enter your code" subtitle="Open your authenticator app, or use a recovery code">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <TextField label="Code" autoFocus autoComplete="one-time-code" value={code} error={error} onChange={(e) => setCode(e.target.value)} />
        <button type="submit" disabled={busy || !code} className="btn-primary w-full min-h-[48px] text-base">
          {busy ? <Spinner size="sm" /> : 'Continue'}
        </button>
        <button type="button" onClick={onCancel} className="btn-text w-full">Back to sign in</button>
      </form>
    </AuthShell>
  );
};

export default TwoFactorStep;
