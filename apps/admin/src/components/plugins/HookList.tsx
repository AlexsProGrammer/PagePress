// Developer mode: every hook, who listens with which priority, how long it takes and what failed

import { useQuery } from '@tanstack/react-query';
import { pluginsApi } from '@/api/plugins';
import { ErrorState } from '@/components/admin/ErrorState';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/format';

export function HookList() {
  const query = useQuery({ queryKey: ['plugins', 'hooks'], queryFn: pluginsApi.hooks, gcTime: 0 });

  return (
    <section aria-label="Hooks" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Hooks</h2>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Refresh</Button>
      </div>
      <p className="text-sm text-muted-foreground">Times and errors since the server started.</p>
      {query.error && <ErrorState message={errorMessage(query.error, 'The hooks could not be loaded')} />}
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
                {handler.owner}: priority {handler.priority}, {handler.calls} calls, {handler.averageMs.toFixed(1)} ms on average,{' '}
                {handler.maxMs.toFixed(1)} ms at most
              </p>
            ))}
            {hook.errors.map((error, index) => (
              <p key={index} className="pl-4 text-destructive">
                {new Date(error.at).toLocaleString()} {error.owner}: {error.message}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
