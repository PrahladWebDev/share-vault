import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MailCheck, ShieldAlert } from 'lucide-react';
import { authAPI } from '../../api/auth';
import { getErrorMessage } from '../../utils/formatters';
import AuthShell from '../../components/auth/AuthShell';
import Spinner from '../../components/ui/Spinner';

const VerifyEmailPage = () => {
  const [params] = useSearchParams();
  const [state, setState] = useState({ status: 'loading' });
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return; // the link works once; don't use it twice
    sent.current = true;
    authAPI
      .verifyEmail(params.get('token'))
      .then(() => setState({ status: 'done' }))
      .catch((err) => setState({ status: 'error', message: getErrorMessage(err) }));
  }, [params]);

  if (state.status === 'loading') {
    return <AuthShell title="Verifying your email"><Spinner /></AuthShell>;
  }
  const done = state.status === 'done';
  return (
    <AuthShell
      icon={done ? MailCheck : ShieldAlert}
      title={done ? 'Email verified' : 'Link not valid'}
      subtitle={done ? 'Your email address is confirmed.' : `${state.message}. You can get a new link in Settings.`}
    >
      <Link to="/dashboard" className="btn-primary w-full min-h-[48px]">Continue</Link>
    </AuthShell>
  );
};

export default VerifyEmailPage;
