// The providers around the admin. Routes are in app/routes.tsx, the frame in app/AppShell.tsx

import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { useAuthStore } from './stores/auth';
import { AppErrorBoundary } from './components/ErrorBoundary';
import { SessionExpiredDialog } from './components/SessionExpiredDialog';
import { router } from './app/routes';

// Create a React Query client with smart retry logic
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60, // 1 minute
      retry: (failureCount, error) => {
        // Don't retry on auth errors or rate limiting
        if (error instanceof Error) {
          const status = (error as { status?: number }).status;
          if (status === 401 || status === 403 || status === 429) {
            return false;
          }
        }
        // Retry once for other errors
        return failureCount < 1;
      },
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
    },
    mutations: {
      retry: false, // Never retry mutations
    },
  },
});

/**
 * Auth initializer - runs once on app mount
 */
function AuthInitializer({ children }: { children: React.ReactNode }) {
  const checkAuth = useAuthStore((state) => state.checkAuth);
  const initialCheckDone = useAuthStore((state) => state._initialCheckDone);
  
  useEffect(() => {
    if (!initialCheckDone) {
      checkAuth();
    }
  }, [checkAuth, initialCheckDone]);
  
  return <>{children}</>;
}

/**
 * Main App component with routing
 */
function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthInitializer>
          {/* Below the builder's top bar, so that a message does not cover Save and Publish */}
          <Toaster position="top-right" offset={{ top: 56 }} richColors closeButton />
          <RouterProvider router={router} />
          <SessionExpiredDialog />
        </AuthInitializer>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default App;

