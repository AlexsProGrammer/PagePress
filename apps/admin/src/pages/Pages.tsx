// PagePress v0.0.43 - 2026-12-31
// The list of pages and posts: one click into the builder, filters in the address, and bulk actions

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

const PAGE_SIZE = 20;

const SORTS = {
  newest: { label: 'Newest first', sortBy: 'createdAt', sortOrder: 'desc' },
  changed: { label: 'Last changed', sortBy: 'updatedAt', sortOrder: 'desc' },
  title: { label: 'Title A to Z', sortBy: 'title', sortOrder: 'asc' },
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
    ? <Badge variant="secondary">Draft</Badge>
    : page.hasDraft ? <Badge variant="outline">Changed</Badge> : <Badge>Published</Badge>;
  if (!page.scheduledAt) return state;
  const at = new Date(page.scheduledAt).toLocaleString('en', { timeZone, dateStyle: 'medium', timeStyle: 'short' });
  return (
    <span className="flex flex-wrap items-center gap-1">
      {state}
      <Badge variant="outline">Scheduled {at}</Badge>
    </span>
  );
}

/** `type` fixes the list to one kind, as the Posts entry of the navigation does */
export function Pages({ type }: { type?: 'post' }) {
  const noun = type === 'post' ? 'post' : 'page';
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
  const typeFilter = type ?? list.get('type');
  const status = list.get('status');
  const sortKey = list.get('sort', 'newest');
  const sort = SORTS[sortKey as keyof typeof SORTS] ?? SORTS.newest;
  const tree = !type && list.get('view', 'list') === 'tree';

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
  const failed = (error: unknown) => toast.error(errorMessage(error, 'The action failed'));

  const bulk = useMutation({
    mutationFn: ({ action, ids, authorId }: { action: BulkAction; ids: string[]; authorId?: string }) =>
      api.pages.bulk(action, ids, authorId),
    onSuccess: (result, { action }) => {
      setPicked(new Set());
      for (const failure of result.failed) toast.error(`${failure.title}: ${failure.message}`);
      if (result.done.length === 0) return;
      const count = `${result.done.length} ${noun}${result.done.length === 1 ? '' : 's'}`;
      if (action === 'delete') {
        const items = result.done.map((id) => ({
          id,
          kind: pages.find((page) => page.id === id)?.type === 'post' ? 'post' as const : 'page' as const,
        }));
        toastTrashed(`Moved ${count} to the trash`, items, client);
      } else {
        toast.success(`${{ publish: 'Published', unpublish: 'Took offline', author: 'Changed the author of' }[action]} ${count}`);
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
        const kind = page.type === 'post' || page.type === 'template' ? page.type : 'page';
        toastTrashed(`Moved "${page.title}" to the trash`, [{ id: page.id, kind }], client);
      } else {
        toast.success({ publish: 'Published', unpublish: 'Taken offline', duplicate: 'Duplicated' }[action]);
      }
    },
    onError: failed,
    onSettled: refresh,
  });
  const busy = bulk.isPending || single.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title={type === 'post' ? 'Posts' : 'Pages'}
        description={type === 'post' ? 'Manage your posts' : 'Manage your website pages, posts, and templates'}
      >
        {canCreate && <Button onClick={() => setNewTitle('')}>Create {type === 'post' ? 'Post' : 'Page'}</Button>}
      </PageHeader>

      <div className="flex flex-wrap gap-3">
        {!tree && (
          <>
            <Input
              className="min-w-0 flex-1 basis-48"
              placeholder={`Search ${noun}s...`}
              aria-label={`Search ${noun}s`}
              value={list.text}
              onChange={(event) => list.setText(event.target.value)}
            />
            {!type && (
              <Select value={typeFilter} onValueChange={(value) => set({ type: value === 'all' ? null : value })}>
                <SelectTrigger className="w-[150px]" aria-label="Type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="page">Pages</SelectItem>
                  <SelectItem value="post">Posts</SelectItem>
                  <SelectItem value="template">Templates</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Select value={status} onValueChange={(value) => set({ status: value === 'all' ? null : value })}>
              <SelectTrigger className="w-[150px]" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="published">Published</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="changed">Changed</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sortKey} onValueChange={(value) => set({ sort: value === 'newest' ? null : value })}>
              <SelectTrigger className="w-[160px]" aria-label="Sort"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(SORTS).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        )}
        {!type && (
          <Button variant="outline" className="ml-auto" aria-pressed={tree} onClick={() => set({ view: tree ? null : 'tree' })}>
            {tree ? 'Show as list' : 'Show as tree'}
          </Button>
        )}
      </div>

      {selected.length > 0 && (
        <div role="toolbar" aria-label="Selected" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="px-2 text-sm font-medium">{selected.length} selected</span>
          {canUpdate && canPublish && (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk.mutate({ action: 'publish', ids: selectedIds })}>Publish</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk.mutate({ action: 'unpublish', ids: selectedIds })}>Take offline</Button>
            </>
          )}
          {canUpdate && canReadUsers && (
            <Select value="" disabled={busy} onValueChange={(authorId) => bulk.mutate({ action: 'author', ids: selectedIds, authorId })}>
              <SelectTrigger className="h-8 w-[170px]" aria-label="Change author"><SelectValue placeholder="Change author" /></SelectTrigger>
              <SelectContent>
                {users.data?.users.map((user) => <SelectItem key={user.id} value={user.id}>{user.username}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {canDelete && (
            <Button size="sm" variant="destructive" loading={bulk.isPending} disabled={busy} onClick={() => bulk.mutate({ action: 'delete', ids: selectedIds })}>
              Delete
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear selection</Button>
        </div>
      )}

      {query.error && <ErrorState message={errorMessage(query.error, `Failed to load ${noun}s`)} onRetry={() => void query.refetch()} />}

      <Card>
        <CardContent className="pt-6">
          {query.isPending ? (
            <ListSkeleton />
          ) : rows.length === 0 ? (
            !query.error && <EmptyState title={`No ${noun}s found.`} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  {mayBulk && (
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        aria-label="Select all"
                        checked={selectable.length > 0 && selected.length === selectable.length}
                        onChange={(event) => setPicked(new Set(event.target.checked ? selectable.map((p) => p.id) : []))}
                      />
                    </TableHead>
                  )}
                  <TableHead>Title</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden lg:table-cell">Author</TableHead>
                  <TableHead className="hidden md:table-cell">Last change</TableHead>
                  {columns.map((column) => <TableHead key={`${column.pluginId}/${column.id}`}>{column.header}</TableHead>)}
                  <TableHead><span className="sr-only">Actions</span></TableHead>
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
                              aria-label={`Select ${page.title}`}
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
                              aria-label={`Sub-pages of ${page.title}`}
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
                              {page.isHomepage && <Badge variant="outline">Home</Badge>}
                              {(isTemplate || (page.type === 'post' && !type)) && <Badge variant="outline" className="capitalize">{page.type}</Badge>}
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
                              <a href={page.isHomepage ? '/' : (page.path ?? '/')} target="_blank" rel="noreferrer" aria-label={`View ${page.title}`} title="View">
                                <ExternalLink />
                              </a>
                            </Button>
                          )}
                          <Button asChild variant="ghost" size="icon-sm">
                            <a href={api.pages.previewUrl(page.id)} target="_blank" rel="noreferrer" aria-label={`Preview ${page.title}`} title="Preview">
                              <Eye />
                            </a>
                          </Button>
                          {mayUpdate && !isTemplate && (
                            <Button variant="ghost" size="icon-sm" aria-label={`Settings of ${page.title}`} title="Settings" onClick={() => setSettingsOf(page)}>
                              <SlidersHorizontal />
                            </Button>
                          )}
                          {(mayUpdate || mayDuplicate || mayDelete) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${page.title}`} disabled={busy}><MoreHorizontal /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {mayUpdate && <DropdownMenuItem onClick={() => navigate(`/pages/${page.id}/edit`)}>Edit in Builder</DropdownMenuItem>}
                                {mayDuplicate && <DropdownMenuItem onClick={() => single.mutate({ page, action: 'duplicate' })}>Duplicate</DropdownMenuItem>}
                                {mayUpdate && canPublish && !page.published && (
                                  <DropdownMenuItem onClick={() => single.mutate({ page, action: 'publish' })}>Publish</DropdownMenuItem>
                                )}
                                {mayUpdate && canPublish && page.published && page.hasDraft && (
                                  <DropdownMenuItem onClick={() => single.mutate({ page, action: 'publish' })}>Publish changes</DropdownMenuItem>
                                )}
                                {mayUpdate && canPublish && page.published && !page.isHomepage && (
                                  <DropdownMenuItem onClick={() => single.mutate({ page, action: 'unpublish' })}>Unpublish</DropdownMenuItem>
                                )}
                                {mayUpdate && canPublish && !isTemplate && (
                                  <DropdownMenuItem onClick={() => setScheduleOf(page)}>Schedule…</DropdownMenuItem>
                                )}
                                {mayDelete && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-destructive" onClick={() => single.mutate({ page, action: 'delete' })}>
                                      Move to trash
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

      {newTitle !== null && <NewPageDialog type={type ?? 'page'} initialTitle={newTitle} onClose={() => setNewTitle(null)} />}
      {scheduleOf && <ScheduleDialog page={scheduleOf} timeZone={timeZone} onClose={() => setScheduleOf(null)} />}
      {settingsOf && <PageSettingsSheet page={settingsOf} onClose={() => setSettingsOf(null)} />}
    </div>
  );
}
