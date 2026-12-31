// Register page

import { RegisterForm } from '../components/RegisterForm';
import { AuthLayout } from '@/components/admin/AuthLayout';

export function RegisterPage() {
  return (
    <AuthLayout title="Register" heading="PagePress" description="Create your account">
      <RegisterForm />
    </AuthLayout>
  );
}
