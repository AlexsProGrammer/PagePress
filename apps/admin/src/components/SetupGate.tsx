// A new installation has no account yet: every address leads to the setup, and afterwards
// the setup address leads away

import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';

export function SetupGate() {
  const { _initialCheckDone, setupComplete, isAuthenticated } = useAuthStore();
  const { pathname } = useLocation();

  // Nothing is known before the first check, and the routes below wait for it themselves
  if (_initialCheckDone) {
    if (!setupComplete && pathname !== '/setup') return <Navigate to="/setup" replace />;
    if (setupComplete && pathname === '/setup') {
      return <Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />;
    }
  }
  return <Outlet />;
}
