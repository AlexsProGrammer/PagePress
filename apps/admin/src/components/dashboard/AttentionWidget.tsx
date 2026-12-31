// Problems that somebody should look at. Not shown when there are none

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { AttentionItem } from '@pagepress/types';
import { api } from '@/api';
import { WidgetCard } from './WidgetCard';

function describe(item: AttentionItem): { text: string; link: string; action: string } {
  switch (item.kind) {
    case 'notFound':
      return {
        text: `Visitors often open addresses that do not exist: ${item.addresses.map((a) => `${a.path} (${a.hits})`).join(', ')}`,
        link: '/redirects',
        action: 'Add redirects',
      };
    case 'missingAltText':
      return {
        text: item.count === 1 ? '1 image has no alt text' : `${item.count} images have no alt text`,
        link: '/media',
        action: 'Open media',
      };
    case 'noBackup':
      return {
        text: item.lastBackupAt
          ? `The last backup is from ${new Date(item.lastBackupAt).toLocaleDateString()}`
          : 'There is no backup yet',
        link: '/settings?tab=system',
        action: 'Make a backup',
      };
    case 'failedJobs':
      return {
        text: `${item.count === 1 ? 'A background task' : `${item.count} background tasks`} failed${item.lastError ? `: ${item.lastError}` : ''}`,
        link: '/email?tab=jobs',
        action: 'Look at it',
      };
  }
}

export function AttentionWidget() {
  const { data } = useQuery({ queryKey: ['dashboard', 'attention'], queryFn: api.dashboard.attention, staleTime: 0 });
  if (!data?.items.length) return null;

  return (
    <WidgetCard title="Needs attention">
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
