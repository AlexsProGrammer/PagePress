// Register page

import { RegisterForm } from '../components/RegisterForm';
import { AuthLayout } from '@/components/admin/AuthLayout';
import { t } from '@/i18n';

export function RegisterPage() {
  return (
    <AuthLayout title={t('Register')} heading={t('PagePress')} description={t('Create your account')}>
      <RegisterForm />
    </AuthLayout>
  );
}
