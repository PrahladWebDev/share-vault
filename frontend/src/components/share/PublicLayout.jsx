import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileX, Lock } from 'lucide-react';
import Logo from '../ui/Logo';
import LegalLinks from '../ui/LegalLinks';
import Spinner from '../ui/Spinner';
import Field from '../ui/Field';
import { getErrorMessage } from '../../utils/formatters';

/** Frame for the pages visitors see without an account. */
export const PublicLayout = ({ children, wide = false }) => (
  <div className="min-h-screen bg-vault-dark app-backdrop flex flex-col">
    <header className="h-16 px-4 sm:px-6 flex items-center justify-between border-b border-vault-border/60 bg-vault-panel/80 backdrop-blur">
      <Logo size={36} className="!gap-2.5" wordmarkClassName="text-lg" />
      <Link to="/register" className="btn-text !min-h-[36px] !px-4 !py-1 text-xs">
        Create free account →
      </Link>
    </header>
    <main className="flex-1 flex items-center justify-center px-5 py-10">
      <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-md'}`}>{children}</div>
    </main>
    <LegalLinks className="pb-6" />
  </div>
);

export const PublicLoading = () => (
  <div className="min-h-screen bg-vault-dark app-backdrop flex items-center justify-center">
    <Spinner size="lg" className="text-brand-400" />
  </div>
);

export const PublicError = ({ title, message }) => (
  <PublicLayout>
    <div className="surface text-center p-10 animate-slide-up">
      <div className="mx-auto mb-5 h-20 w-20 rounded-full bg-red-500/15 flex items-center justify-center">
        <FileX className="h-10 w-10 text-red-300" />
      </div>
      <h1 className="text-2xl font-bold text-white mb-2 tracking-tight">{title}</h1>
      <p className="text-gray-400 text-sm mb-7">{message}</p>
      <Link to="/" className="btn-secondary">Go Home</Link>
    </div>
  </PublicLayout>
);

/** `unlock(password)` must resolve to the access key. */
export const PasswordGate = ({ unlock, onUnlocked }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onUnlocked(await unlock(password));
    } catch (err) {
      setError(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <PublicLayout>
      <form onSubmit={submit} className="surface p-7 sm:p-8 animate-slide-up">
        <div className="h-12 w-12 rounded-2xl bg-brand-600/20 flex items-center justify-center mb-4">
          <Lock className="h-6 w-6 text-brand-300" />
        </div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Password needed</h1>
        <p className="text-sm text-gray-400 mt-1 mb-6">Ask the person who sent you this link for the password.</p>
        <Field label="Password" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p role="alert" className="error-text">{error}</p>}
        <button type="submit" disabled={busy || !password} className="btn-primary w-full min-h-[48px] mt-5 text-base">
          {busy ? <Spinner size="sm" /> : 'Open'}
        </button>
      </form>
    </PublicLayout>
  );
};
