// PagePress v0.0.27 - 2026-12-30
// Status, Publish, View page and the version menu in the top bar

import { contentPermission, type Permission } from '@pagepress/types';
import { shortcutLabel } from '../shortcuts';
import { useState } from 'react';
import { ExternalLink, History, MoreHorizontal, Eye, Undo2, CloudOff, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useBuilderStore } from '@/stores/builder';
import { useCan } from '@/hooks/useCan';
import { documentsOf, kindOf } from '@/api';
import { cn } from '@/lib/utils';
import { useBuilderContext } from '../context';
import { HistoryDialog } from '../versions/HistoryDialog';

/** Whether the draft is saved and published, next to the title */
export function SaveStatusText() {
  const { page } = useBuilderContext();
  const { saveStatus, hasUnsavedChanges } = useBuilderStore();
  const hasDraft = !!page.draftJson;
  const status = (() => {
    if (saveStatus === 'saving') return { text: 'Saving...', color: 'text-yellow-700 dark:text-yellow-400' };
    if (saveStatus === 'error') return { text: 'Not saved', color: 'text-red-700 dark:text-red-400' };
    if (hasUnsavedChanges) return { text: 'Unsaved changes', color: 'text-orange-700 dark:text-orange-400' };
    if (page.published) {
      return hasDraft
        ? { text: 'Unpublished changes', color: 'text-orange-700 dark:text-orange-400' }
        : { text: 'Published', color: 'text-green-700 dark:text-green-400' };
    }
    return { text: 'Draft saved', color: 'text-muted-foreground' };
  })();

  return (
    <span className={cn('flex items-center gap-1 text-xs', status.color)}>
      <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      <span role="status">{status.text}</span>
    </span>
  );
}

export function PublishControls() {
  const { page, save, publish, unpublish, discardDraft, restoreRevision, isSaving } = useBuilderContext();
  const { hasUnsavedChanges } = useBuilderStore();
  const canPublish = useCan((page.entry ? contentPermission(page.type, 'publish') : 'pages.publish') as Permission);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const isGlobal = page.type === 'global';
  const hasDraft = !!page.draftJson;
  const changed = hasDraft || hasUnsavedChanges;
  // Only pages have an address of their own
  const liveUrl = !page.published ? null : page.entry ? page.path ?? null
    : page.type === 'page' ? (page.isHomepage ? '/' : `/${page.slug}`) : null;

  const handlePublish = async () => {
    setPublishing(true);
    await publish();
    setPublishing(false);
  };

  const openDraftPreview = async () => {
    // Opened right away, a window opened after the request would be blocked
    const tab = window.open('', '_blank');
    if (hasUnsavedChanges && !(await save({ silent: true }))) {
      tab?.close();
      return;
    }
    if (tab) tab.location.href = documentsOf(kindOf(page)).previewUrl(page.id);
  };

  return (
    <>
      {liveUrl && (
        <a
          href={liveUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          View page
        </a>
      )}

      <Button
        size="sm"
        className="h-8"
        onClick={handlePublish}
        disabled={!canPublish || publishing || isSaving || (page.published && !changed)}
        title={canPublish ? undefined : 'You do not have permission to publish'}
      >
        {publishing ? 'Publishing...' : 'Publish'}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="More actions">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={isSaving || !hasUnsavedChanges} onClick={() => void save()}>
            <Save className="h-4 w-4 mr-2" />
            Save draft ({shortcutLabel('save')})
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setHistoryOpen(true)}>
            <History className="h-4 w-4 mr-2" />
            History
          </DropdownMenuItem>
          <DropdownMenuItem onClick={openDraftPreview}>
            <Eye className="h-4 w-4 mr-2" />
            Preview draft in new tab
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!changed} onClick={() => setDiscardOpen(true)}>
            <Undo2 className="h-4 w-4 mr-2" />
            Discard changes
          </DropdownMenuItem>
          {canPublish && !isGlobal && (
            <DropdownMenuItem disabled={!page.published} onClick={() => void unpublish()}>
              <CloudOff className="h-4 w-4 mr-2" />
              Unpublish
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {historyOpen && (
        <HistoryDialog
          pageId={page.id}
          kind={kindOf(page)}
          onClose={() => setHistoryOpen(false)}
          onRestore={(revisionId) => {
            setHistoryOpen(false);
            void restoreRevision(revisionId);
          }}
        />
      )}

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
            <AlertDialogDescription>
              The builder goes back to the published version. Your changes are kept in History.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void discardDraft()}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
