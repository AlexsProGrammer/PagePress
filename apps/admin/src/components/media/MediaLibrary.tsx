// PagePress v0.0.35 - 2026-12-30
// The media library: the page and the picker of the builder use this one component.
// Files can be dropped or pasted anywhere on it, filtered, put in folders, and selected for bulk changes

import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { api, type MediaItem, type MediaKind, type MediaListParams } from '@/api';
import { useCan } from '@/hooks/useCan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { MediaDetails } from './MediaDetails';
import { FolderDialog } from './FolderDialog';
import { useMediaFolders, useMediaList, useRefreshMedia } from './useMediaData';
import { useUploads, type UploadItem } from './useUploads';
import {
  KIND_LABELS, KIND_PLURALS, dimensionsOf, formatDate, formatFileSize, kindIcon, missesAltText, thumbnailUrl,
} from './format';
import { t } from '@/i18n';

const PAGE_SIZE = 24;
const ALL = 'all';
const NONE = 'none';

/** What the picker offers. The page offers every kind */
export type LibraryAccept = 'image' | 'video' | 'all';

const KIND_BY_ACCEPT: Record<LibraryAccept, MediaKind | null> = { image: 'image', video: 'video', all: null };

export interface MediaLibraryProps {
  initialSearch?: string;
  /** `manage` is the Media page. `pick` lets the caller choose one file */
  mode: 'manage' | 'pick';
  accept?: LibraryAccept;
  /** The file that is chosen, in pick mode */
  chosen?: MediaItem | null;
  onChoose?: (item: MediaItem | null) => void;
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Only drags that carry files are handled, so that text can still be dropped into inputs */
function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files');
}

export function MediaLibrary({ mode, accept = 'all', chosen, onChoose, initialSearch = '' }: MediaLibraryProps) {
  const canUpload = useCan('media.create');
  const canEdit = useCan('media.update');
  const canDelete = useCan('media.delete');
  const refresh = useRefreshMedia();
  const manage = mode === 'manage';

  // Filters
  const fixedKind = KIND_BY_ACCEPT[accept];
  const [kind, setKind] = useState<string>(ALL);
  const [folder, setFolder] = useState<string>(ALL);
  const [searchText, setSearchText] = useState(initialSearch);
  const search = useDebounced(searchText, 300);
  const [sort, setSort] = useState<NonNullable<MediaListParams['sort']>>('newest');
  const [missingAlt, setMissingAlt] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [page, setPage] = useState(1);

  // Selection and dialogs
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detailId, setDetailId] = useState<string | null>(null);
  // Kept when the file leaves the current list, for example by a move to another folder
  const [detailSnapshot, setDetailSnapshot] = useState<MediaItem | null>(null);
  const [folderDialog, setFolderDialog] = useState(false);
  const [bulkFolder, setBulkFolder] = useState<string>('');
  const [bulkDelete, setBulkDelete] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeKind = (fixedKind ?? (kind === ALL ? null : kind)) as MediaKind | null;
  const params: MediaListParams = useMemo(() => ({
    page,
    limit: PAGE_SIZE,
    kind: activeKind ?? undefined,
    folder: folder === ALL ? undefined : folder,
    search: search.trim() || undefined,
    sort,
    altMissing: missingAlt || undefined,
  }), [page, activeKind, folder, search, sort, missingAlt]);

  const list = useMediaList(params);
  const folders = useMediaFolders();
  const folderNames = useMemo(() => new Map((folders.data ?? []).map((item) => [item.id, item.name])), [folders.data]);

  const items = list.data?.media ?? [];
  const pagination = list.data?.pagination ?? { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 };
  const detail = detailId
    ? items.find((item) => item.id === detailId) ?? (detailSnapshot?.id === detailId ? detailSnapshot : null)
    : null;

  const uploads = useUploads(refresh);

  /** A filter change starts again at the first page and forgets the selection */
  const change = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
    setSelected(new Set());
    setBulkMessage(null);
  };

  const folderForUploads = folder !== ALL && folder !== NONE ? { folderId: folder } : {};
  const upload = (files: File[]) => {
    if (!canUpload || files.length === 0) return;
    setError(null);
    void uploads.start(files, folderForUploads);
  };

  // Paste: an image on the clipboard is uploaded to the library that is open
  useEffect(() => {
    if (!canUpload) return;
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      upload(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // upload reads the current folder; the listener is replaced when it changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUpload, folder, uploads.start]);

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const choose = (item: MediaItem) => {
    if (!manage) onChoose?.(chosen?.id === item.id ? null : item);
    else {
      setDetailId(item.id);
      setDetailSnapshot(item);
    }
  };

  const moveSelected = async () => {
    if (!bulkFolder) return;
    setError(null);
    const target = bulkFolder === NONE ? null : bulkFolder;
    try {
      for (const id of selected) await api.media.update(id, { folderId: target });
      setSelected(new Set());
      setBulkFolder('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The files could not be moved'));
    }
  };

  /** Files that something uses are kept. Only unused ones are deleted, without `force` */
  const deleteSelected = async () => {
    setError(null);
    let deleted = 0;
    const kept: string[] = [];
    for (const id of selected) {
      try {
        await api.media.delete(id);
        deleted++;
      } catch {
        const name = items.find((item) => item.id === id)?.originalName ?? 'A file';
        kept.push(name);
      }
    }
    setSelected(new Set());
    setBulkDelete(false);
    setBulkMessage(
      kept.length === 0
        ? `${deleted} deleted`
        : `${deleted} deleted. Kept because they are used: ${kept.join(', ')}`,
    );
    await refresh();
  };

  const openPicker = () => document.getElementById('media-upload-input')?.click();

  const isEmpty = !list.isLoading && items.length === 0;
  const filtered = search.trim() !== '' || kind !== ALL || folder !== ALL || missingAlt;

  return (
    <div
      className="space-y-4"
      onDragEnter={(event) => {
        if (canUpload && carriesFiles(event)) { event.preventDefault(); setDragging(true); }
      }}
      onDragOver={(event) => {
        if (canUpload && carriesFiles(event)) event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!canUpload || !carriesFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        upload(Array.from(event.dataTransfer.files));
      }}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder={t('Search by name, title or alternative text')}
          value={searchText}
          onChange={(e) => { setSearchText(e.target.value); setPage(1); }}
          className="w-full sm:w-72"
          aria-label={t('Search files')}
        />
        {!fixedKind && (
          <Select value={kind} onValueChange={change(setKind)}>
            <SelectTrigger className="w-[150px]" aria-label={t('Kind of file')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All kinds')}</SelectItem>
              {(Object.keys(KIND_LABELS) as MediaKind[]).map((value) => (
                <SelectItem key={value} value={value}>{KIND_PLURALS[value]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={folder} onValueChange={change(setFolder)}>
          <SelectTrigger className="w-[170px]" aria-label={t('Folder')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All folders')}</SelectItem>
            <SelectItem value={NONE}>{t('Not in a folder')}</SelectItem>
            {(folders.data ?? []).map((item) => (
              <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(value) => change(setSort)(value as typeof sort)}>
          <SelectTrigger className="w-[150px]" aria-label={t('Sort')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">{t('Newest first')}</SelectItem>
            <SelectItem value="oldest">{t('Oldest first')}</SelectItem>
            <SelectItem value="name">{t('Name')}</SelectItem>
            <SelectItem value="size">{t('Size')}</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant={missingAlt ? 'default' : 'outline'}
          size="sm"
          aria-pressed={missingAlt}
          onClick={() => change(setMissingAlt)(!missingAlt)}
        >
          {t('Images without alt text')}
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          {manage && (
            <Button variant="outline" onClick={() => setView(view === 'grid' ? 'list' : 'grid')}>
              {view === 'grid' ? t('List view') : t('Grid view')}
            </Button>
          )}
          {manage && canEdit && (
            <Button variant="outline" onClick={() => setFolderDialog(true)}>{t('Folders')}</Button>
          )}
          {canUpload && (
            <>
              <input
                id="media-upload-input"
                type="file"
                multiple
                className="hidden"
                accept={accept === 'image' ? 'image/*' : accept === 'video' ? 'video/*' : undefined}
                onChange={(e) => {
                  upload(Array.from(e.target.files ?? []));
                  e.target.value = '';
                }}
              />
              <Button onClick={openPicker}>{t('Upload File')}</Button>
            </>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* Uploads in progress, and the ones that failed */}
      {uploads.items.length > 0 && (
        <UploadList items={uploads.items} onDismiss={uploads.dismiss} />
      )}

      {/* Bulk changes */}
      {manage && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <span className="font-medium">{t('{{size}} selected', { size: selected.size })}</span>
          {canEdit && (
            <>
              <Select value={bulkFolder} onValueChange={setBulkFolder}>
                <SelectTrigger className="w-[170px]" aria-label={t('Move to folder')}>
                  <SelectValue placeholder={t('Move to folder')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('Not in a folder')}</SelectItem>
                  {(folders.data ?? []).map((item) => (
                    <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" disabled={!bulkFolder} onClick={() => void moveSelected()}>{t('Move')}</Button>
            </>
          )}
          {canDelete && !bulkDelete && (
            <Button size="sm" variant="destructive" onClick={() => setBulkDelete(true)}>{t('Delete')}</Button>
          )}
          {canDelete && bulkDelete && (
            <>
              <span className="text-muted-foreground">{t('Files that are used stay.')}</span>
              <Button size="sm" variant="destructive" onClick={() => void deleteSelected()}>{t('Delete {{size}}', { size: selected.size })}</Button>
              <Button size="sm" variant="ghost" onClick={() => setBulkDelete(false)}>{t('Cancel')}</Button>
            </>
          )}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>{t('Clear')}</Button>
        </div>
      )}
      {bulkMessage && <p className="text-sm text-muted-foreground">{bulkMessage}</p>}

      {/* Files */}
      <div
        className={`relative min-h-[240px] rounded-lg transition-colors ${dragging ? 'ring-2 ring-primary bg-primary/5' : ''}`}
        aria-busy={list.isFetching}
      >
        {list.isLoading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
          </div>
        ) : list.isError ? (
          <p className="py-12 text-center text-destructive">{list.error instanceof Error ? list.error.message : t('The files could not be loaded')}</p>
        ) : isEmpty ? (
          <div className="py-12 text-center text-muted-foreground space-y-3">
            <p>{filtered ? t('No file matches these filters.') : t('No files uploaded yet.')}</p>
            {canUpload && !filtered && (
              <>
                <p className="text-sm">{t('Drop files here, or paste an image.')}</p>
                <Button onClick={openPicker}>{t('Upload Your First File')}</Button>
              </>
            )}
          </div>
        ) : view === 'grid' || !manage ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {items.map((item) => (
              <MediaTile
                key={item.id}
                item={item}
                folderName={item.folderId ? folderNames.get(item.folderId) : undefined}
                selectable={manage}
                selected={manage ? selected.has(item.id) : chosen?.id === item.id}
                onOpen={() => choose(item)}
                onToggle={() => toggle(item.id)}
              />
            ))}
          </div>
        ) : (
          <MediaTable
            items={items}
            folderNames={folderNames}
            selected={selected}
            onOpen={choose}
            onToggle={toggle}
          />
        )}

        {dragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg text-lg font-medium text-primary">
            {t('Drop to upload')}
          </div>
        )}
      </div>

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            {t('Page {{page}} of {{totalPages}} · {{total}} files', { page: pagination.page, totalPages: pagination.totalPages, total: pagination.total })}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('Previous')}</Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t('Next')}
            </Button>
          </div>
        </div>
      )}
      {pagination.totalPages <= 1 && pagination.total > 0 && (
        <p className="text-sm text-muted-foreground">{t('{{total}} file', { total: pagination.total })}{pagination.total === 1 ? '' : 's'}</p>
      )}

      {manage && detail && (
        <MediaDetails
          item={detail}
          folders={folders.data ?? []}
          canEdit={canEdit}
          canUpload={canUpload}
          canDelete={canDelete}
          onClose={() => setDetailId(null)}
        />
      )}
      {manage && (
        <FolderDialog
          open={folderDialog}
          onOpenChange={setFolderDialog}
          folders={folders.data ?? []}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      )}
    </div>
  );
}

function UploadList({ items, onDismiss }: { items: UploadItem[]; onDismiss: () => void }) {
  const running = items.some((item) => item.status === 'waiting' || item.status === 'uploading');
  return (
    <Card>
      <CardContent className="pt-6 space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">
            {running ? t('Uploading {{count}} of {{count2}}', { count: items.filter((item) => item.status === 'done' || item.status === 'failed').length, count2: items.length }) : t('Uploads finished')}
          </span>
          {!running && <Button size="sm" variant="ghost" onClick={onDismiss}>{t('Dismiss')}</Button>}
        </div>
        <ul className="space-y-2 max-h-48 overflow-y-auto">
          {items.map((item) => (
            <li key={item.key} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{item.name}</span>
                <span className={item.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
                  {item.status === 'waiting' && t('Waiting')}
                  {item.status === 'uploading' && `${Math.round(item.progress * 100)}%`}
                  {item.status === 'done' && t('Done')}
                  {item.status === 'failed' && (item.error ?? t('Failed'))}
                </span>
              </div>
              {(item.status === 'uploading' || item.status === 'waiting') && (
                <div className="h-1 mt-1 rounded bg-muted overflow-hidden">
                  <div className="h-full bg-primary transition-all" style={{ width: `${Math.round(item.progress * 100)}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function MediaTile({
  item, folderName, selectable, selected, onOpen, onToggle,
}: {
  item: MediaItem;
  folderName?: string;
  selectable: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const label = item.title || item.originalName;
  return (
    <div
      className={`group relative rounded-lg border-2 overflow-hidden bg-card transition-colors ${
        selected ? 'border-primary ring-2 ring-primary/20' : 'border-transparent hover:border-muted-foreground/30'
      }`}
    >
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={t('Open {{label}}', { label: label })}>
        <div className="aspect-square bg-muted flex items-center justify-center overflow-hidden">
          {item.kind === 'image' ? (
            <img src={thumbnailUrl(item)} alt={item.altText || ''} loading="lazy" className="w-full h-full object-cover" />
          ) : (
            <span className="text-4xl">{kindIcon(item.kind)}</span>
          )}
        </div>
        <div className="p-2 space-y-0.5">
          <p className="text-sm font-medium truncate" title={label}>{label}</p>
          <p className="text-xs text-muted-foreground truncate">
            {formatFileSize(item.size)}{folderName ? ` · ${folderName}` : ''}
          </p>
          {missesAltText(item) && <p className="text-xs text-amber-700 dark:text-amber-400">{t('No alt text')}</p>}
        </div>
      </button>
      {selectable && (
        <input
          type="checkbox"
          aria-label={t('Select {{label}}', { label: label })}
          checked={selected}
          onChange={onToggle}
          className={`absolute top-2 left-2 h-4 w-4 rounded accent-primary ${selected ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
        />
      )}
    </div>
  );
}

function MediaTable({
  items, folderNames, selected, onOpen, onToggle,
}: {
  items: MediaItem[];
  folderNames: Map<string, string>;
  selected: Set<string>;
  onOpen: (item: MediaItem) => void;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left">
          <tr>
            <th className="p-2 w-8" aria-label={t('Select')} />
            <th className="p-2">{t('Name')}</th>
            <th className="p-2">{t('Kind')}</th>
            <th className="p-2">{t('Size')}</th>
            <th className="p-2">{t('Dimensions')}</th>
            <th className="p-2">{t('Alt text')}</th>
            <th className="p-2">{t('Folder')}</th>
            <th className="p-2">{t('Uploaded')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-t hover:bg-muted/30 cursor-pointer" onClick={() => onOpen(item)}>
              <td className="p-2" onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  aria-label={t('Select {{originalName}}', { originalName: item.originalName })}
                  checked={selected.has(item.id)}
                  onChange={() => onToggle(item.id)}
                  className="h-4 w-4 accent-primary"
                />
              </td>
              <td className="p-2 max-w-[260px] truncate font-medium">{item.title || item.originalName}</td>
              <td className="p-2">{item.kind ? KIND_LABELS[item.kind] : t('File')}</td>
              <td className="p-2 whitespace-nowrap">{formatFileSize(item.size)}</td>
              <td className="p-2 whitespace-nowrap">{dimensionsOf(item)}</td>
              <td className="p-2">{missesAltText(item) ? <span className="text-amber-700 dark:text-amber-400">{t('Missing')}</span> : item.altText ?? ''}</td>
              <td className="p-2">{item.folderId ? folderNames.get(item.folderId) ?? '' : ''}</td>
              <td className="p-2 whitespace-nowrap">{formatDate(item.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
