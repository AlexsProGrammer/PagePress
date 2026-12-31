// Login page

import { LoginForm } from '../components/LoginForm';
import { AuthLayout } from '@/components/admin/AuthLayout';

export function LoginPage() {
  return (
    <AuthLayout title="Sign in" heading="PagePress" description="Sign in to your account">
      <LoginForm />
    </AuthLayout>
  );
}
