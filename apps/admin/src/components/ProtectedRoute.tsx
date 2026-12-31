// PagePress v0.0.28 - 2026-12-30
// Protected route component that requires authentication

import { Navigate, useLocation } from 'react-router-dom';
import type { Permission } from '@pagepress/types';
import { useAuthStore } from '../stores/auth';
import { t } from '@/i18n';

interface ProtectedRouteProps {
  children: React.ReactNode;
  /** All of these are needed, otherwise the user is sent to the dashboard */
  permissions?: Permission[];
}

/**
 * Loading spinner component
 */
function LoadingSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent"></div>
        <p className="text-muted-foreground">{t('Loading...')}</p>
      </div>
    </div>
  );
}

/**
 * Protected route wrapper
 * Redirects to login if not authenticated
 */
export function ProtectedRoute({ children, permissions = [] }: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated } = useAuthStore();
  const location = useLocation();
  
  // Show loading state while checking auth
  if (isLoading) {
    return <LoadingSpinner />;
  }
  
  // Redirect to login if not authenticated
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  
  if (!permissions.every((p) => user?.permissions?.includes(p))) {
    return <Navigate to="/dashboard" replace />;
  }
  
  return <>{children}</>;
}

/**
 * Public route that redirects authenticated users
 * Useful for login/register pages
 */
export function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { _initialCheckDone, isAuthenticated } = useAuthStore();
  const location = useLocation();
  
  // Only before the first check: a spinner during a login would empty the form
  if (!_initialCheckDone) {
    return <LoadingSpinner />;
  }
  
  // Redirect to dashboard if already authenticated
  if (isAuthenticated) {
    const from = (location.state as { from?: Location })?.from?.pathname || '/dashboard';
    return <Navigate to={from} replace />;
  }
  
  return <>{children}</>;
}
