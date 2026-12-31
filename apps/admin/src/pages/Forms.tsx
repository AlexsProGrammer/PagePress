// Messages sent with forms: an inbox per form, privacy requests and the settings of all forms

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Submission, SubmissionStatus } from '@pagepress/types';
import { api } from '@/api';
import { formKeys } from '@/api/forms';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { FormSettingsCard } from '@/components/forms/FormSettingsCard';
import { PrivacyCard } from '@/components/forms/PrivacyCard';
import { SubmissionDialog } from '@/components/forms/SubmissionDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCan } from '@/hooks/useCan';
import { errorMessage } from '@/lib/format';
import { t, dateLocale } from '@/i18n';

const VIEWS: Array<{ label: string; status?: SubmissionStatus }> = [
  { label: t('Inbox') }, { label: t('New'), status: 'new' }, { label: t('Read'), status: 'read' }, { label: t('Spam'), status: 'spam' },
];

const summaryOf = (submission: Submission): string => submission.data
  .filter((item) => item.type !== 'hidden' && item.type !== 'consent')
  .map((item) => (typeof item.value === 'string' ? item.value : item.value.originalName))
  .join(' · ');

export function FormsPage() {
  const client = useQueryClient();
  const canUpdate = useCan('forms.update');
  const canDelete = useCan('forms.delete');
  const canSettings = useCan('settings.read');
  const forms = useQuery({ queryKey: formKeys.list, queryFn: async () => (await api.forms.list()).forms });
  const [chosen, setChosen] = useState<string | null>(null);
  const [status, setStatus] = useState<SubmissionStatus | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<Submission | null>(null);
  const [toDelete, setToDelete] = useState<string[] | null>(null);

  const formId = chosen ?? forms.data?.[0]?.formId ?? '';
  const filter = { status, search: search || undefined, page };
  const inbox = useQuery({
    queryKey: formKeys.inbox(formId, filter),
    queryFn: () => api.forms.inbox(formId, filter),
    enabled: !!formId,
  });
  const rows = inbox.data?.submissions ?? [];

  const refresh = () => {
    setSelected([]);
    return client.invalidateQueries({ queryKey: formKeys.all });
  };
  const mark = useMutation({
    mutationFn: ({ ids, to }: { ids: string[]; to: SubmissionStatus }) => api.forms.setStatus(ids, to),
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error, t('That did not work'))),
  });
  const remove = useMutation({
    mutationFn: (ids: string[]) => api.forms.delete(ids),
    onSuccess: async ({ deleted }) => {
      toast.success(t('{{deleted}} message{{value}} deleted', { deleted: deleted, value: deleted === 1 ? '' : 's' }));
      setToDelete(null);
      setOpen(null);
      await refresh();
    },
    onError: (error) => toast.error(errorMessage(error, t('That did not work'))),
  });

  const choose = (change: () => void) => {
    change();
    setPage(1);
    setSelected([]);
  };
  const show = (submission: Submission) => {
    setOpen(submission);
    if (submission.status === 'new' && canUpdate) mark.mutate({ ids: [submission.id], to: 'read' });
  };

  if (forms.isError) return <ErrorState message={errorMessage(forms.error, t('The messages could not be loaded'))} onRetry={() => void forms.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title={t('Form messages')} description={t('What visitors sent with the forms of your site')} />

      {forms.data && forms.data.length === 0 && (
        <p className="text-muted-foreground">{t('No messages yet. Add a Form block to a page and publish it.')}</p>
      )}

      {!!forms.data?.length && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Forms')}>
          {forms.data.map((form) => (
            <Button
              key={form.formId}
              variant={form.formId === formId ? 'default' : 'outline'}
              aria-pressed={form.formId === formId}
              onClick={() => choose(() => setChosen(form.formId))}
            >
              {form.formName}
              {form.unread > 0 && <Badge variant="secondary" className="ml-2">{t('{{unread}} new', { unread: form.unread })}</Badge>}
            </Button>
          ))}
        </div>
      )}

      {formId && (
        <Card>
          <CardHeader className="gap-3">
            <CardTitle>{t('Messages')}</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {VIEWS.map((view) => (
                <Button key={view.label} size="sm" variant={view.status === status ? 'secondary' : 'ghost'}
                  aria-pressed={view.status === status} onClick={() => choose(() => setStatus(view.status))}>
                  {view.label}
                </Button>
              ))}
              <Input className="max-w-60" aria-label={t('Search messages')} placeholder={t('Search')}
                value={search} onChange={(event) => choose(() => setSearch(event.target.value))} />
              <Button asChild size="sm" variant="outline">
                <a href={api.forms.exportUrl(formId, filter)} download>{t('Export CSV')}</a>
              </Button>
            </div>
            {selected.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {canUpdate && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => mark.mutate({ ids: selected, to: 'read' })}>{t('Mark read')}</Button>
                    <Button size="sm" variant="outline" onClick={() => mark.mutate({ ids: selected, to: status === 'spam' ? 'new' : 'spam' })}>
                      {status === 'spam' ? t('Not spam') : t('Mark as spam')}
                    </Button>
                  </>
                )}
                {canDelete && <Button size="sm" variant="destructive" onClick={() => setToDelete(selected)}>{t('Delete')}</Button>}
              </div>
            )}
          </CardHeader>
          <CardContent>
            {inbox.isError && <ErrorState message={errorMessage(inbox.error, t('The messages could not be loaded'))} onRetry={() => void inbox.refetch()} />}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><span className="sr-only">{t('Select')}</span></TableHead>
                  <TableHead>{t('Received')}</TableHead>
                  <TableHead>{t('Message')}</TableHead>
                  <TableHead>{t('Page')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <input type="checkbox" aria-label={t('Select message of {{value}}', { value: new Date(row.createdAt).toLocaleString(dateLocale) })}
                        checked={selected.includes(row.id)}
                        onChange={(event) => setSelected(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{new Date(row.createdAt).toLocaleString(dateLocale)}</TableCell>
                    <TableCell className="max-w-md">
                      <button type="button" className="block w-full truncate text-left hover:underline" onClick={() => show(row)}>
                        {summaryOf(row) || t('Open')}
                      </button>
                    </TableCell>
                    <TableCell>{row.page}</TableCell>
                    <TableCell><Badge variant={row.status === 'new' ? 'default' : 'outline'}>{row.status}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {inbox.data && rows.length === 0 && <p className="py-4 text-sm text-muted-foreground">{t('No messages here.')}</p>}
            {inbox.data && inbox.data.total > inbox.data.perPage && (
              <div className="flex items-center justify-end gap-2 pt-3">
                <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('Previous')}</Button>
                <Button size="sm" variant="outline" disabled={page * inbox.data.perPage >= inbox.data.total} onClick={() => setPage(page + 1)}>{t('Next')}</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <PrivacyCard />
      {canSettings && <FormSettingsCard />}

      <SubmissionDialog submission={open} onClose={() => setOpen(null)} onDelete={canDelete ? (id) => setToDelete([id]) : undefined} />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(value) => !value && setToDelete(null)}
        title={t('Delete messages?')}
        description={t('The messages and their files are removed for good.')}
        confirmLabel={t('Delete')}
        busy={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete)}
      />
    </div>
  );
}
