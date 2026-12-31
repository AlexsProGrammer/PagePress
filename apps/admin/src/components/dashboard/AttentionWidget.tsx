// Problems that somebody should look at. Not shown when there are none

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { AttentionItem } from '@pagepress/types';
import { api } from '@/api';
import { WidgetCard } from './WidgetCard';
import { t, dateLocale } from '@/i18n';

function describe(item: AttentionItem): { text: string; link: string; action: string } {
  switch (item.kind) {
    case 'notFound':
      return {
        text: t('Visitors often open addresses that do not exist: {{addresses}}', { addresses: item.addresses.map((a) => `${a.path} (${a.hits})`).join(', ') }),
        link: '/redirects',
        action: t('Add redirects'),
      };
    case 'missingAltText':
      return {
        text: item.count === 1 ? t('1 image has no alt text') : t('{{count}} images have no alt text', { count: item.count }),
        link: '/media',
        action: t('Open media'),
      };
    case 'noBackup':
      return {
        text: item.lastBackupAt
          ? t('The last backup is from {{date}}', { date: new Date(item.lastBackupAt).toLocaleDateString(dateLocale) })
          : t('There is no backup yet'),
        link: '/settings?tab=system',
        action: t('Make a backup'),
      };
    case 'failedJobs':
      return {
        text: `${item.count === 1 ? t('A background task failed') : t('{{count}} background tasks failed', { count: item.count })}${item.lastError ? `: ${item.lastError}` : ''}`,
        link: '/email?tab=jobs',
        action: t('Look at it'),
      };
  }
}

export function AttentionWidget() {
  const { data } = useQuery({ queryKey: ['dashboard', 'attention'], queryFn: api.dashboard.attention, staleTime: 0 });
  if (!data?.items.length) return null;

  return (
    <WidgetCard title={t('Needs attention')}>
      <ul className="space-y-2 text-sm">
        {data.items.map((item) => {
          const { text, link, action } = describe(item);
          return (
            <li key={item.kind} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{text}</span>
              <Link to={link} className="shrink-0 font-medium underline underline-offset-4">{action}</Link>
            </li>
          );
        })}
      </ul>
    </WidgetCard>
  );
}
