// Login page

import { LoginForm } from '../components/LoginForm';
import { AuthLayout } from '@/components/admin/AuthLayout';
import { t } from '@/i18n';

export function LoginPage() {
  return (
    <AuthLayout title={t('Sign in')} heading={t('PagePress')} description={t('Sign in to your account')}>
      <LoginForm />
    </AuthLayout>
  );
}
