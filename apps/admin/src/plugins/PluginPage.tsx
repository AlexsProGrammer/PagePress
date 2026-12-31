// /ext/<plugin>/<path>: a page of a plugin

import { useParams } from 'react-router-dom';
import { PageHeader } from '@/components/admin/PageHeader';
import { EmptyState } from '@/components/admin/EmptyState';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { useAuthStore } from '@/stores/auth';
import { PluginBoundary } from './PluginBoundary';
import { mayUse, usePluginStore } from './store';
import { t } from '@/i18n';

export function PluginPage() {
  const { pluginId, '*': path = '' } = useParams<{ pluginId: string; '*': string }>();
  const permissions = useAuthStore((state) => state.user?.permissions);
  const ready = usePluginStore((state) => state.ready);
  const pages = usePluginStore((state) => state.pages);
  const page = pages.filter(mayUse(permissions))
    .find((entry) => entry.pluginId === pluginId && entry.path.replace(/^\/+/, '') === path);

  if (!ready) return <ListSkeleton />;
  if (!page) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('Not found')} />
        <EmptyState title={t('This page does not exist, or its plugin is not active.')} />
      </div>
    );
  }
  const Component = page.component;
  return (
    <PluginBoundary key={`${page.pluginId}/${page.path}`} pluginId={page.pluginId} pluginName={page.pluginName}>
      <Component />
    </PluginBoundary>
  );
}
