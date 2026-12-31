import { lazy, Suspense } from 'react';
import { useParams } from 'react-router-dom';
import { loadAdminPlugins } from '@/plugins/loader';
import { RouteErrorBoundary } from '@/components/ErrorBoundary';
import { t } from '@/i18n';

// Plugins first, so that their blocks are known when the builder is built
const BuilderPage = lazy(async () => {
  await loadAdminPlugins();
  const [builder, { syncPluginBlocks }] = await Promise.all([
    import('@/pages/Builder'), import('@/components/builder/blocks/catalog'),
  ]);
  syncPluginBlocks();
  return { default: builder.BuilderPage };
});

export function PageLoader() {
  return (
    <div role="status" aria-label={t('Loading')} className="flex min-h-[400px] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

/** A new builder for every document, also when one is opened from inside another */
export function BuilderRoute({ kind }: { kind: 'page' | 'global' | 'entry' }) {
  const { id } = useParams<{ id: string }>();
  return (
    <RouteErrorBoundary key={`${kind}:${id}`}>
      <Suspense fallback={<PageLoader />}><BuilderPage kind={kind} /></Suspense>
    </RouteErrorBoundary>
  );
}
