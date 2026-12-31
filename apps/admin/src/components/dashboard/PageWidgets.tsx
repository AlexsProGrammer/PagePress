// "Continue working" and "Drafts"

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { DashboardPage } from '@pagepress/types';
import { api } from '@/api';
import { useCan } from '@/hooks/useCan';
import { Badge } from '@/components/ui/badge';
import { WidgetCard } from './WidgetCard';
import { t, dateLocale } from '@/i18n';

function PageList({ pages, empty }: { pages: DashboardPage[]; empty: string }) {
  const canUpdate = useCan('pages.update');
  if (pages.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {pages.map((page) => (
        <li key={page.id} className="flex items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <Link
              to={page.type !== 'page' ? `/content/${page.type}/${page.id}` : canUpdate ? `/pages/${page.id}/edit` : `/pages?search=${encodeURIComponent(page.title)}`}
              className="block truncate font-medium hover:underline"
            >
              {page.title}
            </Link>
            <p className="text-xs text-muted-foreground">{new Date(page.editedAt).toLocaleString(dateLocale)}</p>
          </div>
          {!page.published
            ? <Badge variant="secondary">{t('Never published')}</Badge>
            : page.hasDraft && <Badge variant="outline">{t('Unpublished changes')}</Badge>}
        </li>
      ))}
    </ul>
  );
}

export function RecentWidget() {
  // Always read again: coming back from the builder, the list has changed
  const query = useQuery({ queryKey: ['dashboard', 'recent'], queryFn: api.dashboard.recent, staleTime: 0 });
  return (
    <WidgetCard title={t('Continue working')} query={query}>
      <PageList pages={query.data?.pages ?? []} empty={t('You have not edited a page yet.')} />
    </WidgetCard>
  );
}

export function DraftsWidget() {
  const query = useQuery({ queryKey: ['dashboard', 'drafts'], queryFn: api.dashboard.drafts, staleTime: 0 });
  return (
    <WidgetCard title={t('Drafts')} query={query}>
      <PageList pages={query.data?.pages ?? []} empty={t('Everything is published.')} />
    </WidgetCard>
  );
}
