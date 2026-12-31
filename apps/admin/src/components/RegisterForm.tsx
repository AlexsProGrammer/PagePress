// The account for an invite link. Without a link there is no registration

import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { roleLabel, type UserRole } from '@pagepress/types';
import { useAuthStore } from '../stores/auth';
import { api, ApiError } from '@/api';
import { Button } from './ui/button';
import { AccountFields } from './AccountFields';
import { EMPTY_ACCOUNT, accountProblem } from '../lib/account';
import { t } from '@/i18n';

type Invite =
  | { state: 'checking' }
  | { state: 'valid'; role: UserRole; email: string | null }
  | { state: 'refused'; reason: string }
  | { state: 'failed'; reason: string };

export function RegisterForm() {
  const [account, setAccount] = useState(EMPTY_ACCOUNT);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invite, setInvite] = useState<Invite>({ state: 'checking' });
  const [attempt, setAttempt] = useState(0);

  const { register, error, clearError } = useAuthStore();
  const navigate = useNavigate();
  const inviteToken = useSearchParams()[0].get('invite');

  useEffect(() => {
    if (!inviteToken) return;
    api.invites.validate(inviteToken)
      .then(({ invite: found }) => {
        setInvite({ state: 'valid', role: found.role as UserRole, email: found.email });
        const { email } = found;
        if (email) setAccount((current) => ({ ...current, email }));
      })
      .catch((err: unknown) => {
        // Unknown, used and expired are final. Everything else can be tried again
        const refused = err instanceof ApiError && (err.status === 400 || err.status === 404);
        setInvite({
          state: refused ? 'refused' : 'failed',
          reason: err instanceof Error ? err.message : t('The invite could not be checked'),
        });
      });
  }, [inviteToken, attempt]);

  if (!inviteToken) return <Navigate to="/login" replace />;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    clearError();
    const problem = accountProblem(account);
    setValidationError(problem);
    if (problem) return;

    setIsSubmitting(true);
    try {
      await register(account.username, account.email, account.password, { inviteToken });
      navigate('/dashboard', { replace: true });
    } catch {
      // Error is handled by store
    } finally {
      setIsSubmitting(false);
    }
  };

  const backToLogin = (
    <p className="text-center text-sm text-muted-foreground">
      <Link to="/login" className="font-medium underline underline-offset-4">{t('Back to login')}</Link>
    </p>
  );

  if (invite.state === 'checking') {
    return <p role="status" className="text-center text-muted-foreground">{t('Checking your invite...')}</p>;
  }

  if (invite.state !== 'valid') {
    return (
      <div className="space-y-6 text-center">
        <h2 className="text-xl font-semibold">
          {invite.state === 'refused' ? t('This invite link does not work') : t('The invite could not be checked')}
        </h2>
        <p role="alert" className="text-destructive">{invite.reason}</p>
        {invite.state === 'refused'
          ? <p className="text-sm text-muted-foreground">{t('Ask the person who invited you for a new link.')}</p>
          : <Button type="button" variant="outline" onClick={() => { setInvite({ state: 'checking' }); setAttempt(attempt + 1); }}>{t('Try again')}</Button>}
        {backToLogin}
      </div>
    );
  }

  const displayError = validationError || error;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {displayError && (
        <div role="alert" className="rounded-lg border border-destructive px-4 py-3 text-destructive">
          {displayError}
        </div>
      )}

      <div className="rounded-lg border bg-muted px-4 py-3 text-sm text-foreground">
        {t('You\'ve been invited as')}{' '}<strong>{t(roleLabel(invite.role))}</strong>.
        {invite.email && <>{' '}{t('Registering for')}{' '}<strong>{invite.email}</strong>.</>}
      </div>

      <AccountFields value={account} onChange={setAccount} fixedEmail={!!invite.email} />

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? t('Creating Account...') : t('Create Account')}
      </Button>

      {backToLogin}
    </form>
  );
}
