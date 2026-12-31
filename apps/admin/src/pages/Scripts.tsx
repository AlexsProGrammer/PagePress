// All custom code of the site: the scripts with their switch and order, and the pages that hold code of
// their own

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import type { Script, ScriptList } from '@pagepress/types';
import { scriptsApi } from '@/api/scripts';
import { EmptyState } from '@/components/admin/EmptyState';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { describeConditions, POSITION_LABELS, TYPE_LABELS } from '@/components/scripts/labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { errorMessage } from '@/lib/format';
import { reloadAfterRestart } from '@/plugins/restart';
import { t } from '@/i18n';

const PART_LABELS = { css: 'CSS', jsHead: t('JavaScript in head'), jsBody: t('JavaScript at the end') } as const;

export function ScriptsPage() {
  const client = useQueryClient();
  const list = useQuery({ queryKey: ['scripts'], queryFn: scriptsApi.list });
  const [dragged, setDragged] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const scripts = list.data?.scripts ?? [];

  const toggle = async (script: Script, enabled: boolean) => {
    try {
      const result = await scriptsApi.setEnabled(script.id, enabled);
      if (result.restarting) {
        setRestarting(true);
        await reloadAfterRestart();
      }
    } catch (error) {
      toast.error(errorMessage(error, t('The script could not be changed')));
    }
    void list.refetch();
  };

  /** Show the new order at once, then store it */
  const move = async (id: string, to: number) => {
    const from = scripts.findIndex((script) => script.id === id);
    if (from < 0 || to < 0 || to >= scripts.length || from === to) return;
    const next = [...scripts];
    next.splice(to, 0, ...next.splice(from, 1));
    client.setQueryData<ScriptList>(['scripts'], (data) => data && { ...data, scripts: next });
    try {
      await scriptsApi.reorder(next.map((script) => script.id));
    } catch (error) {
      toast.error(errorMessage(error, t('The order could not be saved')));
    }
    void list.refetch();
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Scripts')} description={t('All custom code of the site. The order is the order on the page')}>
        <Button asChild><Link to="/scripts/new">{t('New script')}</Link></Button>
      </PageHeader>

      {restarting && <p role="status" className="rounded-md border p-3 text-sm">{t('The server is restarting. This page reloads by itself.')}</p>}
      {list.data?.safeMode && <p className="rounded-md border border-destructive p-3 text-sm">{t('Safe mode is on: no script runs.')}</p>}
      {list.error && <ErrorState message={errorMessage(list.error, t('The scripts could not be loaded'))} onRetry={() => void list.refetch()} />}
      {list.isPending && <ListSkeleton />}
      {list.data && scripts.length === 0 && <EmptyState title={t('No scripts yet')}>{t('Add analytics, fonts, styles or your own code.')}</EmptyState>}

      {scripts.length > 0 && (
        <ul aria-label={t('Scripts')} className="divide-y rounded-md border">
          {scripts.map((script, index) => (
            <li
              key={script.id}
              className="flex flex-wrap items-center gap-3 p-3"
              draggable
              onDragStart={() => setDragged(script.id)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => { if (dragged) void move(dragged, index); setDragged(null); }}
            >
              <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" aria-hidden="true" />
              <Switch checked={script.enabled} onCheckedChange={(on) => void toggle(script, on)} aria-label={`${script.name} on`} />
              <div className="min-w-0 flex-1">
                <Link to={`/scripts/${script.id}`} className="font-medium underline-offset-4 hover:underline">{script.name}</Link>
                <p className="text-sm text-muted-foreground">
                  {TYPE_LABELS[script.type]}
                  {script.type !== 'server' && ` · ${POSITION_LABELS[script.position]} · ${describeConditions(script.conditions)}`}
                </p>
                {script.lastError && (
                  <p className="text-sm text-destructive">
                    {t('Last error: {{message}}', { message: script.lastError.message })}
                    {script.lastError.line ? t(' (line {{line}})', { line: script.lastError.line }) : ''}
                    {script.lastError.page ? ` on ${script.lastError.page}` : ''}
                  </p>
                )}
              </div>
              {list.data?.testing.includes(script.id) && <Badge variant="secondary">{t('Testing')}</Badge>}
              <Button variant="ghost" size="icon" aria-label={t('Move {{name}} up', { name: script.name })} disabled={index === 0} onClick={() => void move(script.id, index - 1)}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" aria-label={t('Move {{name}} down', { name: script.name })} disabled={index === scripts.length - 1} onClick={() => void move(script.id, index + 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {!!list.data?.pageCode.length && (
        <section aria-labelledby="page-code" className="space-y-2">
          <h2 id="page-code" className="text-lg font-semibold">{t('Code of single pages')}</h2>
          <p className="text-sm text-muted-foreground">{t('It stays with its page. Edit it in the page settings of the builder.')}</p>
          <ul className="divide-y rounded-md border">
            {list.data.pageCode.map((entry) => (
              <li key={entry.pageId} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                <Link to={`/pages/${entry.pageId}/edit`} className="font-medium underline-offset-4 hover:underline">{entry.title}</Link>
                <span className="text-muted-foreground">{entry.parts.map((part) => PART_LABELS[part]).join(', ')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
