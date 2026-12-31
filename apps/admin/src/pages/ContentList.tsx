// The entries of one content type

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import type { ContentType } from '@pagepress/types';
import { api } from '@/api';
import { entryKeys, useContentTypes, useEntryList, type EntryRow } from '@/api/entries';
import { EmptyState } from '@/components/admin/EmptyState';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { Pagination } from '@/components/admin/Pagination';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDocumentTitle } from '@/app/useDocumentTitle';
import { useContentCan } from '@/hooks/useContentCan';
import { useListParams } from '@/hooks/useListParams';
import { errorMessage, relativeTime } from '@/lib/format';
import { toastTrashed } from '@/lib/trashActions';
import { t } from '@/i18n';
import { LanguageBadge, TranslationsDialog } from '@/components/Translations';
import { useLanguages } from '@/hooks/useLanguages';

export function ContentListPage({ type: fixed }: { type?: string }) {
  const params = useParams<{ type: string }>();
  const slug = fixed ?? params.type!;
  const types = useContentTypes();
  if (types.isPending) return <ListSkeleton />;
  const type = types.data?.find((one) => one.slug === slug);
  if (!type) return <ErrorState message={errorMessage(types.error, t('This content type does not exist, or you may not read it'))} onRetry={() => void types.refetch()} />;
  return <EntryList key={slug} type={type} />;
}

function NewEntryDialog({ type, initialTitle, onClose }: { type: ContentType; initialTitle: string; onClose: () => void }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [title, setTitle] = useState(initialTitle);
  const create = useMutation({
    mutationFn: () => api.entries.create({ type: type.slug, title: title.trim() }),
    onSuccess: ({ entry }) => {
      toast.success(t('Created'));
      void client.invalidateQueries({ queryKey: entryKeys.all });
      navigate(`/content/${type.slug}/${entry.id}`);
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t('New entry in {{name}}', { name: type.name })}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (title.trim()) create.mutate(); }}>
          <div className="space-y-1">
            <Label htmlFor="entry-new-title">{t('Title')}</Label>
            <Input id="entry-new-title" value={title} maxLength={255} autoFocus onChange={(event) => setTitle(event.target.value)} />
          </div>
          {create.error && <p role="alert" className="text-sm text-destructive">{errorMessage(create.error, t('Failed to create'))}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('Cancel')}</Button>
            <Button type="submit" disabled={!title.trim()} loading={create.isPending}>{t('Create')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EntryList({ type }: { type: ContentType }) {
  useDocumentTitle(type.name);
  const { multilingual } = useLanguages();
  const [translationsOf, setTranslationsOf] = useState<{ id: string; title: string } | null>(null);
  const navigate = useNavigate();
  const can = useContentCan(type.slug);
  const client = useQueryClient();
  const list = useListParams();
  const sort = list.get('sort', '');
  const [sortBy, sortOrder] = sort ? sort.split(':') as [string, 'asc' | 'desc'] : [undefined, undefined];
  const query = useEntryList({ type: type.slug, page: list.page, search: list.search || undefined, sortBy, sortOrder });
  const entries = query.data?.entries ?? [];
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selected = entries.filter((entry) => picked.has(entry.id)).map((entry) => entry.id);
  /** The title that the new entry starts with, or null while nothing is being added */
  const [adding, setAdding] = useState<string | null>(null);
  const { set } = list;
  const wantsNew = list.params.has('new');
  // Opened while rendering; the effect only tidies the address afterwards
  if (wantsNew && can('create') && adding === null) setAdding(list.params.get('title') ?? '');
  useEffect(() => {
    if (wantsNew) set({ new: null, title: null }, true);
  }, [wantsNew, set]);

  const refresh = () => client.invalidateQueries({ queryKey: entryKeys.all });
  const failed = (error: unknown) => toast.error(errorMessage(error, t('The action failed')));
  const trashed = (ids: string[], text: string) => toastTrashed(text, ids.map((id) => ({ id, kind: 'entry' as const })), client);

  const bulk = useMutation({
    mutationFn: (action: 'publish' | 'unpublish' | 'delete') => api.entries.bulk(action, selected),
    onSuccess: (result, action) => {
      setPicked(new Set());
      for (const failure of result.failed) toast.error(`${failure.title}: ${failure.message}`);
      if (result.done.length === 0) return;
      if (action === 'delete') trashed(result.done, t('Moved {{what}} to the trash', { what: result.done.length }));
      else toast.success(`${action === 'publish' ? t('Published') : t('Took offline')} ${result.done.length}`);
    },
    onError: failed,
    onSettled: refresh,
  });
  const single = useMutation({
    mutationFn: async ({ entry, action }: { entry: EntryRow; action: 'publish' | 'unpublish' | 'duplicate' | 'delete' }) => {
      if (action === 'publish') await api.entries.publish(entry.id);
      else if (action === 'unpublish') await api.entries.unpublish(entry.id);
      else if (action === 'duplicate') await api.entries.duplicate(entry.id);
      else await api.entries.delete(entry.id);
    },
    onSuccess: (_data, { entry, action }) => {
      if (action === 'delete') trashed([entry.id], t('Moved "{{title}}" to the trash', { title: entry.title }));
      else toast.success({ publish: t('Published'), unpublish: t('Taken offline'), duplicate: t('Duplicated') }[action]);
    },
    onError: failed,
    onSettled: refresh,
  });
  const busy = bulk.isPending || single.isPending;
  // The first few simple fields get a column
  const columns = type.fields.filter((field) => ['text', 'number', 'date', 'select', 'switch'].includes(field.type)).slice(0, 2);

  return (
    <div className="space-y-6">
      <PageHeader title={type.name} description={t('Manage your {{value}}', { value: type.name.toLowerCase() })}>
        {can('create') && <Button onClick={() => setAdding('')}>{t('Create')}{' '}{type.slug === 'post' ? t('Post') : t('Entry')}</Button>}
      </PageHeader>

      <div className="flex flex-wrap gap-3">
        <Input className="min-w-0 flex-1 basis-48" placeholder={t('Search...')} aria-label={t('Search {{name}}', { name: type.name })} value={list.text}
          onChange={(event) => list.setText(event.target.value)} />
        <select aria-label={t('Sort')} className="h-9 rounded-md border bg-background px-2 text-sm" value={sort}
          onChange={(event) => set({ sort: event.target.value || null })}>
          <option value="">{t('Default order')}</option>
          <option value="createdAt:desc">{t('Newest first')}</option>
          <option value="updatedAt:desc">{t('Last changed')}</option>
          <option value="title:asc">{t('Title A to Z')}</option>
          {type.fields.filter((field) => ['text', 'number', 'date'].includes(field.type)).flatMap((field) => [
            <option key={`${field.id}a`} value={`${field.key}:asc`}>{t('{{label}}, ascending', { label: field.label })}</option>,
            <option key={`${field.id}d`} value={`${field.key}:desc`}>{t('{{label}}, descending', { label: field.label })}</option>,
          ])}
        </select>
      </div>

      {selected.length > 0 && (
        <div role="toolbar" aria-label={t('Selected')} className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="px-2 text-sm font-medium">{t('{{count}} selected', { count: selected.length })}</span>
          {can('publish') && <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk.mutate('publish')}>{t('Publish')}</Button>}
          {can('publish') && <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk.mutate('unpublish')}>{t('Take offline')}</Button>}
          {can('delete') && <Button size="sm" variant="destructive" disabled={busy} onClick={() => bulk.mutate('delete')}>{t('Delete')}</Button>}
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>{t('Clear selection')}</Button>
        </div>
      )}

      {query.error && <ErrorState message={errorMessage(query.error, t('Failed to load'))} onRetry={() => void query.refetch()} />}

      <Card>
        <CardContent className="pt-6">
          {query.isPending ? <ListSkeleton /> : entries.length === 0 ? (
            !query.error && <EmptyState title={t('No {{value}} found.', { value: type.name.toLowerCase() })} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8"><span className="sr-only">{t('Select')}</span></TableHead>
                  <TableHead>{t('Title')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                  {columns.map((field) => <TableHead key={field.id} className="hidden lg:table-cell">{field.label}</TableHead>)}
                  <TableHead className="hidden md:table-cell">{t('Last change')}</TableHead>
                  <TableHead><span className="sr-only">{t('Actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>
                      <input type="checkbox" className="h-4 w-4" aria-label={t('Select {{title}}', { title: entry.title })} checked={picked.has(entry.id)}
                        onChange={() => {
                          const next = new Set(picked);
                          if (!next.delete(entry.id)) next.add(entry.id);
                          setPicked(next);
                        }} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Link className="font-medium hover:underline" to={`/content/${type.slug}/${entry.id}`}>{entry.title}</Link><LanguageBadge locale={entry.locale} />
                      {entry.path && <span className="block break-all text-xs text-muted-foreground">{entry.path}</span>}
                    </TableCell>
                    <TableCell>
                      {!entry.published ? <Badge variant="secondary">{t('Draft')}</Badge>
                        : entry.hasDraft ? <Badge variant="outline">{t('Changed')}</Badge> : <Badge>{t('Published')}</Badge>}
                      {entry.scheduledAt && <Badge variant="outline">{t('Scheduled')}</Badge>}
                    </TableCell>
                    {columns.map((field) => (
                      <TableCell key={field.id} className="hidden text-muted-foreground lg:table-cell">
                        {String(entry.data[field.key] ?? '')}
                      </TableCell>
                    ))}
                    <TableCell className="hidden text-muted-foreground md:table-cell">{relativeTime(entry.updatedAt)}</TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={t('Actions for {{title}}', { title: entry.title })} disabled={busy}><MoreHorizontal /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild><a href={api.entries.previewUrl(entry.id)} target="_blank" rel="noreferrer">{t('Preview')}</a></DropdownMenuItem>
                          {can('create') && <DropdownMenuItem onClick={() => single.mutate({ entry, action: 'duplicate' })}>{t('Duplicate')}</DropdownMenuItem>}
                          {multilingual && <DropdownMenuItem onClick={() => setTranslationsOf(entry)}>{t('Translations')}</DropdownMenuItem>}
                          {can('publish') && (!entry.published || entry.hasDraft) && <DropdownMenuItem onClick={() => single.mutate({ entry, action: 'publish' })}>{t('Publish')}</DropdownMenuItem>}
                          {can('publish') && entry.published && <DropdownMenuItem onClick={() => single.mutate({ entry, action: 'unpublish' })}>{t('Unpublish')}</DropdownMenuItem>}
                          {can('delete') && <DropdownMenuItem className="text-destructive" onClick={() => single.mutate({ entry, action: 'delete' })}>{t('Move to trash')}</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {translationsOf && (
        <TranslationsDialog kind="entry" id={translationsOf.id} title={translationsOf.title}
          onOpen={(id) => navigate(`/content/${type.slug}/${id}`)} onClose={() => setTranslationsOf(null)} />
      )}

      {query.data && <Pagination page={query.data.pagination.page} totalPages={query.data.pagination.totalPages} onChange={(page) => set({ page: String(page) })} />}
      {adding !== null && <NewEntryDialog type={type} initialTitle={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}
