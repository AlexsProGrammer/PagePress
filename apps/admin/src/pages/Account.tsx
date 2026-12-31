// Forgotten password, and the two pages that links in emails lead to

import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '@/api';
import { AuthLayout } from '@/components/admin/AuthLayout';
import { PasswordRules } from '@/components/PasswordRules';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/format';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';

const BackToLogin = () => (
  <p className="text-center text-sm">
    <Link to="/login" className="underline underline-offset-4">{t('Back to sign in')}</Link>
  </p>
);

function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="rounded-lg border border-destructive px-4 py-3 text-destructive">{errorMessage(error, t('That did not work'))}</p>;
}

function Done({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-4">
      <p role="status" className="text-center">{children}</p>
      <BackToLogin />
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => api.auth.forgotPassword(email) });
  const submit = (event: FormEvent) => { event.preventDefault(); send.mutate(); };

  return (
    <AuthLayout title={t('Forgot password')} heading={t('PagePress')} description={t('Get a link to set a new password')}>
      {send.isSuccess ? <Done>{send.data.message}</Done> : (
        <form onSubmit={submit} className="space-y-4">
          <Problem error={send.error} />
          <div>
            <label htmlFor="forgot-email" className="mb-1 block text-sm font-medium">{t('Email')}</label>
            <Input id="forgot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </div>
          <Button type="submit" className="w-full" loading={send.isPending}>{t('Send link')}</Button>
          <BackToLogin />
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const token = useSearchParams()[0].get('token') ?? '';
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => api.auth.resetPassword(token, password),
    // All sessions have ended, this one too
    onSuccess: () => useAuthStore.setState({ user: null, isAuthenticated: false }),
  });
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };

  return (
    <AuthLayout title={t('New password')} heading={t('PagePress')} description={t('Set a new password')}>
      {save.isSuccess ? <Done>{t('The password was changed. Sign in with the new one.')}</Done> : (
        <form onSubmit={submit} className="space-y-4">
          <Problem error={save.error} />
          <div>
            <label htmlFor="new-password" className="mb-1 block text-sm font-medium">{t('New password')}</label>
            <Input id="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
          </div>
          <PasswordRules id="reset-rules" password={password} />
          <Button type="submit" className="w-full" loading={save.isPending}>{t('Save password')}</Button>
          <BackToLogin />
        </form>
      )}
    </AuthLayout>
  );
}

/** A button instead of doing it on open, so that a mail scanner that follows the link changes nothing */
export function ConfirmEmailPage() {
  const token = useSearchParams()[0].get('token') ?? '';
  const checkAuth = useAuthStore((state) => state.checkAuth);
  const signedIn = useAuthStore((state) => state.isAuthenticated);
  const confirm = useMutation({
    mutationFn: () => api.auth.confirmEmail(token),
    onSuccess: () => { if (signedIn) void checkAuth(); },
  });

  return (
    <AuthLayout title={t('Confirm email')} heading={t('PagePress')} description={t('Confirm your new email address')}>
      {confirm.isSuccess ? <Done>{t('Your email address is now {{email}}.', { email: confirm.data.email })}</Done> : (
        <div className="space-y-4">
          <Problem error={confirm.error} />
          <Button className="w-full" loading={confirm.isPending} onClick={() => confirm.mutate()}>{t('Confirm the address')}</Button>
          <BackToLogin />
        </div>
      )}
    </AuthLayout>
  );
}
