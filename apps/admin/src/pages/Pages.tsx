// PagePress v0.0.43 - 2026-12-31
// The list of pages and templates: one click into the builder, filters in the address, and bulk actions

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, ExternalLink, Eye, MoreHorizontal, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { api, type Page } from '@/api';
import { pageKeys, usePageList, type PageListParams } from '@/api/pages';
import { useAllUsers } from '@/api/users';
import { PageHeader } from '@/components/admin/PageHeader';
import { ErrorState } from '@/components/admin/ErrorState';
import { EmptyState } from '@/components/admin/EmptyState';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Pagination } from '@/components/admin/Pagination';
import { NewPageDialog } from '@/components/pages/NewPageDialog';
import { ScheduleDialog } from '@/components/pages/ScheduleDialog';
import { useTimeZone } from '@/hooks/useTimeZone';
import { PageSettingsSheet } from '@/components/pages/PageSettingsSheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PluginBoundary } from '@/plugins/PluginBoundary';
import { usePluginStore } from '@/plugins/store';
import { useCan } from '@/hooks/useCan';
import { useListParams } from '@/hooks/useListParams';
import { errorMessage, formatDate, relativeTime } from '@/lib/format';
import { toastTrashed } from '@/lib/trashActions';
import { t } from '@/i18n';
import { LanguageBadge, TranslationsDialog } from '@/components/Translations';
import { useLanguages } from '@/hooks/useLanguages';

const PAGE_SIZE = 20;

const SORTS = {
  newest: { label: t('Newest first'), sortBy: 'createdAt', sortOrder: 'desc' },
  changed: { label: t('Last changed'), sortBy: 'updatedAt', sortOrder: 'desc' },
  title: { label: t('Title A to Z'), sortBy: 'title', sortOrder: 'asc' },
} as const;

type BulkAction = 'publish' | 'unpublish' | 'author' | 'delete';
type SingleAction = 'publish' | 'unpublish' | 'duplicate' | 'delete';

interface Row {
  page: Page;
  depth: number;
  hasChildren: boolean;
}

/** Pages below their parents. The children of a closed page are left out */
function asTree(pages: Page[], closed: ReadonlySet<string>): Row[] {
  const ids = new Set(pages.map((page) => page.id));
  const children = new Map<string, Page[]>();
  for (const page of pages) {
    const parent = page.parentId && ids.has(page.parentId) ? page.parentId : '';
    children.set(parent, [...(children.get(parent) ?? []), page]);
  }
  const rows: Row[] = [];
  const add = (parent: string, depth: number) => {
    for (const page of children.get(parent) ?? []) {
      const hasChildren = children.has(page.id);
      rows.push({ page, depth, hasChildren });
      if (hasChildren && !closed.has(page.id)) add(page.id, depth + 1);
    }
  };
  add('', 0);
  return rows;
}

function toggled(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

function StatusBadges({ page, timeZone }: { page: Page; timeZone: string }) {
  const state = !page.published
    ? <Badge variant="secondary">{t('Draft')}</Badge>
    : page.hasDraft ? <Badge variant="outline">{t('Changed')}</Badge> : <Badge>{t('Published')}</Badge>;
  if (!page.scheduledAt) return state;
  const at = new Date(page.scheduledAt).toLocaleString('en', { timeZone, dateStyle: 'medium', timeStyle: 'short' });
  return (
    <span className="flex flex-wrap items-center gap-1">
      {state}
      <Badge variant="outline">{t('Scheduled {{at}}', { at })}</Badge>
    </span>
  );
}

export function Pages() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const canCreate = useCan('pages.create');
  const canUpdate = useCan('pages.update');
  const canDelete = useCan('pages.delete');
  const canPublish = useCan('pages.publish');
  const canReadUsers = useCan('users.read');
  const canCreateTemplates = useCan('templates.create');
  const canUpdateTemplates = useCan('templates.update');
  const canDeleteTemplates = useCan('templates.delete');

  const list = useListParams();
  const columns = usePluginStore((state) => state.columns);
  const typeFilter = list.get('type');
  const status = list.get('status');
  const sortKey = list.get('sort', 'newest');
  const sort = SORTS[sortKey as keyof typeof SORTS] ?? SORTS.newest;
  const tree = list.get('view', 'list') === 'tree';

  // The tree needs every page, so it has no search or filters
  const params: PageListParams = tree
    ? { tree: true, type: 'page', sortBy: 'title', sortOrder: 'asc' }
    : {
        page: list.page,
        limit: PAGE_SIZE,
        type: typeFilter === 'all' ? undefined : typeFilter,
        published: status === 'published' ? true : status === 'draft' ? false : undefined,
        changed: status === 'changed' ? true : undefined,
        search: list.search || undefined,
        sortBy: sort.sortBy,
        sortOrder: sort.sortOrder,
      };
  const query = usePageList(params);
  const pages = query.data?.pages ?? [];
  const pagination = query.data?.pagination;

  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const rows = tree ? asTree(pages, closed) : pages.map((page) => ({ page, depth: 0, hasChildren: false }));

  // Only rows that are shown stay selected
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selectable = rows.filter(({ page }) => page.type !== 'template').map(({ page }) => page);
  const selected = selectable.filter((page) => picked.has(page.id));
  const selectedIds = selected.map((page) => page.id);
  const mayBulk = canDelete || canUpdate;
  const users = useAllUsers(canReadUsers && selected.length > 0);

  const { multilingual } = useLanguages();
  const [translationsOf, setTranslationsOf] = useState<Page | null>(null);
  const [settingsOf, setSettingsOf] = useState<Page | null>(null);
  const [scheduleOf, setScheduleOf] = useState<Page | null>(null);
  const timeZone = useTimeZone();

  // The dashboard checklist and the "New" menu lead here
  const wantsNew = list.params.has('new');
  const wantedTitle = list.params.get('title') ?? '';
  const [newTitle, setNewTitle] = useState<string | null>(null);
  const { set } = list;
  // Opened while rendering; the effect only tidies the address afterwards
  if (wantsNew && canCreate && newTitle === null) setNewTitle(wantedTitle);
  useEffect(() => {
    if (wantsNew) set({ new: null, title: null }, true);
  }, [wantsNew, set]);

  const refresh = () => client.invalidateQueries({ queryKey: pageKeys.all });
  const failed = (error: unknown) => toast.error(errorMessage(error, t('The action failed')));

  const bulk = useMutation({
    mutationFn: ({ action, ids, authorId }: { action: BulkAction; ids: string[]; authorId?: string }) =>
      api.pages.bulk(action, ids, authorId),
    onSuccess: (result, { action }) => {
      setPicked(new Set());
      for (const failure of result.failed) toast.error(`${failure.title}: ${failure.message}`);
      if (result.done.length === 0) return;
      const count = t('{{count}} page(s)', { count: result.done.length });
      if (action === 'delete') {
        const items = result.done.map((id) => ({ id, kind: 'page' as const }));
        toastTrashed(t('Moved {{what}} to the trash', { what: count }), items, client);
      } else {
        toast.success(`${{ publish: t('Published'), unpublish: t('Took offline'), author: t('Changed the author of') }[action]} ${count}`);
      }
    },
    onError: failed,
    onSettled: refresh,
  });

  const single = useMutation({
    mutationFn: async ({ page, action }: { page: Page; action: SingleAction }) => {
      if (action === 'publish') await api.pages.publish(page.id);
      else if (action === 'unpublish') await api.pages.unpublish(page.id);
      else if (action === 'duplicate') await api.pages.duplicate(page.id);
      else await api.pages.delete(page.id);
    },
    onSuccess: (_data, { page, action }) => {
      if (action === 'delete') {
        const kind = page.type === 'template' ? 'template' : 'page';
        toastTrashed(t('Moved "{{title}}" to the trash', { title: page.title }), [{ id: page.id, kind }], client);
      } else {
        toast.success({ publish: t('Published'), unpublish: t('Taken offline'), duplicate: t('Duplicated') }[action]);
      }
    },
    onError: failed,
    onSettled: refresh,
  });
  const busy = bulk.isPending || single.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Pages')}
        description={t('Manage your website pages and templates')}
      >
        {canCreate && <Button onClick={() => setNewTitle('')}>{t('Create Page')}</Button>}
      </PageHeader>

      <div className="flex flex-wrap gap-3">
        {!tree && (
          <>
            <Input
              className="min-w-0 flex-1 basis-48"
              placeholder={t('Search pages...')}
              aria-label={t('Search pages')}
              value={list.text}
              onChange={(event) => list.setText(event.target.value)}
            />
              <Select value={typeFilter} onValueChange={(value) => set({ type: value === 'all' ? null : value })}>
                <SelectTrigger className="w-[150px]" aria-label={t('Type')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('All Types')}</SelectItem>
                  <SelectItem value="page">{t('Pages')}</SelectItem>
                  <SelectItem value="template">{t('Templates')}</SelectItem>
                </SelectContent>
              </Select>
            <Select value={status} onValueChange={(value) => set({ status: value === 'all' ? null : value })}>
              <SelectTrigger className="w-[150px]" aria-label={t('Status')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('All Status')}</SelectItem>
                <SelectItem value="published">{t('Published')}</SelectItem>
                <SelectItem value="draft">{t('Draft')}</SelectItem>
                <SelectItem value="changed">{t('Changed')}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sortKey} onValueChange={(value) => set({ sort: value === 'newest' ? null : value })}>
              <SelectTrigger className="w-[160px]" aria-label={t('Sort')}><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(SORTS).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        )}
          <Button variant="outline" className="ml-auto" aria-pressed={tree} onClick={() => set({ view: tree ? null : 'tree' })}>
            {tree ? t('Show as list') : t('Show as tree')}
          </Button>
      </div>

      {selected.length > 0 && (
        <div role="toolbar" aria-label={t('Selected')} className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="px-2 text-sm font-medium">{t('{{count}} selected', { count: selected.length })}</span>
          {canUpdate && canPublish && (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk.mutate({ action: 'publish', ids: selectedIds })}>{t('Publish')}</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk.mutate({ action: 'unpublish', ids: selectedIds })}>{t('Take offline')}</Button>
            </>
          )}
          {canUpdate && canReadUsers && (
            <Select value="" disabled={busy} onValueChange={(authorId) => bulk.mutate({ action: 'author', ids: selectedIds, authorId })}>
              <SelectTrigger className="h-8 w-[170px]" aria-label={t('Change author')}><SelectValue placeholder={t('Change author')} /></SelectTrigger>
              <SelectContent>
                {users.data?.users.map((user) => <SelectItem key={user.id} value={user.id}>{user.username}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {canDelete && (
            <Button size="sm" variant="destructive" loading={bulk.isPending} disabled={busy} onClick={() => bulk.mutate({ action: 'delete', ids: selectedIds })}>
              {t('Delete')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>{t('Clear selection')}</Button>
        </div>
      )}

      {query.error && <ErrorState message={errorMessage(query.error, t('Failed to load'))} onRetry={() => void query.refetch()} />}

      <Card>
        <CardContent className="pt-6">
          {query.isPending ? (
            <ListSkeleton />
          ) : rows.length === 0 ? (
            !query.error && <EmptyState title={t('No pages found.')} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {mayBulk && (
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        aria-label={t('Select all')}
                        checked={selectable.length > 0 && selected.length === selectable.length}
                        onChange={(event) => setPicked(new Set(event.target.checked ? selectable.map((p) => p.id) : []))}
                      />
                    </TableHead>
                  )}
                  <TableHead>{t('Title')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('Author')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('Last change')}</TableHead>
                  {columns.map((column) => <TableHead key={`${column.pluginId}/${column.id}`}>{column.header}</TableHead>)}
                  <TableHead><span className="sr-only">{t('Actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ page, depth, hasChildren }) => {
                  // Templates are pages too, and need the template permission as well
                  const isTemplate = page.type === 'template';
                  const mayUpdate = canUpdate && (!isTemplate || canUpdateTemplates);
                  const mayDuplicate = canCreate && (!isTemplate || canCreateTemplates);
                  const mayDelete = canDelete && (!isTemplate || canDeleteTemplates) && !page.isHomepage;
                  return (
                    <TableRow key={page.id}>
                      {mayBulk && (
                        <TableCell>
                          {!isTemplate && (
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              aria-label={t('Select {{title}}', { title: page.title })}
                              checked={picked.has(page.id)}
                              onChange={() => setPicked(toggled(picked, page.id))}
                            />
                          )}
                        </TableCell>
                      )}
                      <TableCell className="whitespace-normal">
                        <div className="flex items-start gap-1" style={{ paddingLeft: `${depth * 1.5}rem` }}>
                          {tree && (hasChildren ? (
                            <button
                              type="button"
                              className="rounded-sm p-0.5"
                              aria-expanded={!closed.has(page.id)}
                              aria-label={t('Sub-pages of {{title}}', { title: page.title })}
                              onClick={() => setClosed(toggled(closed, page.id))}
                            >
                              {closed.has(page.id) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                            </button>
                          ) : <span className="w-5" />)}
                          <div className="min-w-0">
                            <span className="flex items-center gap-2 font-medium">
                              {mayUpdate
                                ? <Link className="rounded-sm hover:underline" to={`/pages/${page.id}/edit`}>{page.title}</Link>
                                : page.title}
                              <LanguageBadge locale={page.locale} />
                              {page.isHomepage && <Badge variant="outline">{t('Home')}</Badge>}
                              {isTemplate && <Badge variant="outline" className="capitalize">{page.type}</Badge>}
                            </span>
                            {page.path && <span className="block break-all text-xs text-muted-foreground">{page.path}</span>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell><StatusBadges page={page} timeZone={timeZone} /></TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">{page.authorUsername}</TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell" title={formatDate(page.updatedAt)}>
                        {relativeTime(page.updatedAt)}
                      </TableCell>
                      {columns.map(({ pluginId, pluginName, id, cell: Cell }) => (
                        <TableCell key={`${pluginId}/${id}`}>
                          <PluginBoundary pluginId={pluginId} pluginName={pluginName}><Cell page={page} /></PluginBoundary>
                        </TableCell>
                      ))}
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {page.published && !isTemplate && (
                            <Button asChild variant="ghost" size="icon-sm">
                              <a href={page.isHomepage ? '/' : (page.path ?? '/')} target="_blank" rel="noreferrer" aria-label={t('View {{title}}', { title: page.title })} title={t('View')}>
                                <ExternalLink />
                              </a>
                            </Button>
                          )}
                          <Button asChild variant="ghost" size="icon-sm">
                            <a href={api.pages.previewUrl(page.id)} target="_blank" rel="noreferrer" aria-label={t('Preview {{title}}', { title: page.title })} title={t('Preview')}>
                              <Eye />
                            </a>
                          </Button>
                          {mayUpdate && !isTemplate && (
                            <Button variant="ghost" size="icon-sm" aria-label={t('Settings of {{title}}', { title: page.title })} title={t('Settings')} onClick={() => setSettingsOf(page)}>
                              <SlidersHorizontal />
                            </Button>
                          )}
                          {(mayUpdate || mayDuplicate || mayDelete) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={t('Actions for {{title}}', { title: page.title })} disabled={busy}><MoreHorizontal /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {mayUpdate && <DropdownMenuItem onClick={() => navigate(`/pages/${page.id}/edit`)}>{t('Edit in Builder')}</DropdownMenuItem>}
                                {mayDuplicate && <DropdownMenuItem onClick={() => single.mutate({ page, action: 'duplicate' })}>{t('Duplicate')}</DropdownMenuItem>}
                                {multilingual && <DropdownMenuItem onClick={() => setTranslationsOf(page)}>{t('Translations')}</DropdownMenuItem>}
                                {mayUpdate && canPublish && !page.published && (
                                  <DropdownMenuItem onClick={() => single.mutate({ page, action: 'publish' })}>{t('Publish')}</DropdownMenuItem>
                                )}
                                {mayUpdate && canPublish && page.published && page.hasDraft && (
                                  <DropdownMenuItem onClick={() => single.mutate({ page, action: 'publish' })}>{t('Publish changes')}</DropdownMenuItem>
                                )}
                                {mayUpdate && canPublish && page.published && !page.isHomepage && (
                                  <DropdownMenuItem onClick={() => single.mutate({ page, action: 'unpublish' })}>{t('Unpublish')}</DropdownMenuItem>
                                )}
                                {mayUpdate && canPublish && !isTemplate && (
                                  <DropdownMenuItem onClick={() => setScheduleOf(page)}>{t('Schedule…')}</DropdownMenuItem>
                                )}
                                {mayDelete && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-destructive" onClick={() => single.mutate({ page, action: 'delete' })}>
                                      {t('Move to trash')}
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {!tree && pagination && (
        <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={(page) => set({ page: String(page) })} />
      )}

      {newTitle !== null && <NewPageDialog type="page" initialTitle={newTitle} onClose={() => setNewTitle(null)} />}
      {scheduleOf && <ScheduleDialog page={scheduleOf} timeZone={timeZone} onClose={() => setScheduleOf(null)} />}
      {settingsOf && <PageSettingsSheet page={settingsOf} onClose={() => setSettingsOf(null)} />}
      {translationsOf && (
        <TranslationsDialog kind="page" id={translationsOf.id} title={translationsOf.title}
          onOpen={(id) => navigate(`/pages/${id}/edit`)} onClose={() => setTranslationsOf(null)} />
      )}
    </div>
  );
}
