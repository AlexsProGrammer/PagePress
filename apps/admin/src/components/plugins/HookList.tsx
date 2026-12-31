// Developer mode: every hook, who listens with which priority, how long it takes and what failed

import { useQuery } from '@tanstack/react-query';
import { pluginsApi } from '@/api/plugins';
import { ErrorState } from '@/components/admin/ErrorState';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/format';
import { t, dateLocale } from '@/i18n';

export function HookList() {
  const query = useQuery({ queryKey: ['plugins', 'hooks'], queryFn: pluginsApi.hooks, gcTime: 0 });

  return (
    <section aria-label={t('Hooks')} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t('Hooks')}</h2>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t('Refresh')}</Button>
      </div>
      <p className="text-sm text-muted-foreground">{t('Times and errors since the server started.')}</p>
      {query.error && <ErrorState message={errorMessage(query.error, t('The hooks could not be loaded'))} />}
      {query.isPending && <ListSkeleton />}
      <ul className="divide-y rounded-md border">
        {query.data?.hooks.map((hook) => (
          <li key={hook.name} className="space-y-1 p-3 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <code className="font-semibold">{hook.name}</code>
              <Badge variant="outline">{hook.kind}</Badge>
              <span className="text-muted-foreground">{hook.description}</span>
            </p>
            {hook.handlers.map((handler, index) => (
              <p key={index} className="pl-4">
                {t('{{owner}}: priority {{priority}}, {{calls}} calls,', { owner: handler.owner, priority: handler.priority, calls: handler.calls })}{' '}{handler.averageMs.toFixed(1)}{' '}{t('ms on average,')}{' '}
                {handler.maxMs.toFixed(1)}{' '}{t('ms at most')}
              </p>
            ))}
            {hook.errors.map((error, index) => (
              <p key={index} className="pl-4 text-destructive">
                {new Date(error.at).toLocaleString(dateLocale)} {error.owner}: {error.message}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
