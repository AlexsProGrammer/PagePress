// PagePress v0.0.27 - 2026-12-30
// Status, Publish, View page and the version menu in the top bar

import { useState } from 'react';
import { ExternalLink, History, MoreHorizontal, Eye, Undo2, CloudOff } from 'lucide-react';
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
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useBuilderContext } from '../context';
import { HistoryDialog } from '../versions/HistoryDialog';

export function PublishControls() {
  const { page, save, publish, unpublish, discardDraft, restoreRevision, isSaving } = useBuilderContext();
  const { saveStatus, hasUnsavedChanges } = useBuilderStore();
  const canPublish = useCan('pages.publish');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const isGlobal = page.type === 'global';
  const hasDraft = !!page.draftJson;
  const changed = hasDraft || hasUnsavedChanges;
  // Only pages have an address of their own
  const liveUrl = page.published && page.type === 'page' ? (page.isHomepage ? '/' : `/${page.slug}`) : null;

  const status = (() => {
    if (saveStatus === 'saving') return { text: 'Saving...', color: 'text-yellow-500' };
    if (saveStatus === 'error') return { text: 'Not saved', color: 'text-red-500' };
    if (hasUnsavedChanges) return { text: 'Unsaved changes', color: 'text-orange-500' };
    if (page.published) {
      return hasDraft
        ? { text: 'Unpublished changes', color: 'text-orange-500' }
        : { text: 'Published', color: 'text-green-500' };
    }
    return { text: 'Draft saved', color: 'text-muted-foreground' };
  })();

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
    if (tab) tab.location.href = (isGlobal ? api.globalElements : api.pages).previewUrl(page.id);
  };

  return (
    <>
      <span className={cn('text-xs', status.color)} role="status">{status.text}</span>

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
          kind={isGlobal ? 'global' : 'page'}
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
