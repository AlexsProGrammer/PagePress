import { lazy, Suspense } from 'react';
import { useParams } from 'react-router-dom';
import { RouteErrorBoundary } from '@/components/ErrorBoundary';

const BuilderPage = lazy(() => import('@/pages/Builder').then(m => ({ default: m.BuilderPage })));

export function PageLoader() {
  return (
    <div role="status" aria-label="Loading" className="flex min-h-[400px] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

/** A new builder for every document, also when one is opened from inside another */
export function BuilderRoute({ kind }: { kind: 'page' | 'global' }) {
  const { id } = useParams<{ id: string }>();
  return (
    <RouteErrorBoundary key={`${kind}:${id}`}>
      <Suspense fallback={<PageLoader />}><BuilderPage kind={kind} /></Suspense>
    </RouteErrorBoundary>
  );
}
