// The frame of a dashboard widget, with its loading and error state

import { useId, type ReactNode } from 'react';
import { ErrorState } from '@/components/admin/ErrorState';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { t } from '@/i18n';

export function WidgetCard({ title, action, query, children }: {
  title: string;
  action?: ReactNode;
  query?: { isPending: boolean; error: Error | null; refetch: () => unknown };
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <Card role="region" aria-labelledby={headingId} className="h-full">
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <h2 id={headingId} className="font-semibold">{title}</h2>
        {action}
      </CardHeader>
      <CardContent>
        {query?.error
          ? <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
          : query?.isPending ? <p role="status" className="text-sm text-muted-foreground">{t('Loading...')}</p> : children}
      </CardContent>
    </Card>
  );
}
