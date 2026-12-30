// PagePress v0.0.26 - 2026-12-30
// Builder context for saving, publishing and keyboard shortcuts

import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useEditor } from '@craftjs/core';
import { toast } from 'sonner';
import { useBuilderStore } from '@/stores/builder';
import { api, ApiError, type DraftConflict, type Page } from '@/lib/api';
import type { PageActions } from '@/hooks/usePageBuilder';
import { duplicateNode } from '../utils/nodeTree';
import { serializeEditor } from '../utils/missingBlocks';
import { useClipboard } from '../hooks/useClipboard';
import { replaceContent } from '../utils/editorContent';
import { ConflictDialog } from '../versions/ConflictDialog';

/**
 * Builder context value interface
 */
interface BuilderContextValue {
  /** The page as the server has it */
  page: Page;
  /** Save the editor state as a draft. Returns whether it was saved */
  save: (options?: SaveOptions) => Promise<boolean>;
  /** Save and make it live */
  publish: () => Promise<void>;
  unpublish: () => Promise<void>;
  /** Go back to the published content */
  discardDraft: () => Promise<void>;
  /** Put a revision into the draft */
  restoreRevision: (revisionId: string) => Promise<void>;
  /** Somebody else saved first, and the user has not decided yet */
  hasConflict: boolean;
  /** Whether saving is in progress */
  isSaving: boolean;
  /** Duplicate the selected element */
  duplicateSelected: () => void;
  /** Delete the selected element */
  deleteSelected: () => void;
  /** Deselect all elements */
  deselectAll: () => void;
  /** Copy selected element to clipboard */
  copySelected: () => void;
  /** Cut selected element */
  cutSelected: () => void;
  /** Paste from clipboard */
  paste: () => void;
  /** Navigate to sibling */
  navigateToSibling: (direction: 'up' | 'down') => void;
  /** Navigate to parent */
  navigateToParent: () => void;
  /** Navigate to first child */
  navigateToChild: () => void;
}

interface SaveOptions {
  /** No success message, for auto-save */
  silent?: boolean;
  /** Keep the draft this save replaces in the history */
  keepReplaced?: boolean;
}

const BuilderContext = createContext<BuilderContextValue | null>(null);

/**
 * Props for BuilderProvider
 */
interface BuilderProviderProps {
  children: ReactNode;
  page: Page;
  /** Writes to the API */
  pageActions: PageActions;
}

/**
 * Provider component that wraps the builder and provides save/action context
 */
export function BuilderProvider({ children, page, pageActions }: BuilderProviderProps) {
  const { query, actions, selected } = useEditor((state) => ({
    selected: Array.from(state.events.selected),
  }));

  const { 
    setSaveStatus, 
    setLastSavedAt, 
    setSavedContent,
    setHasUnsavedChanges,
    hasUnsavedChanges,
    saveStatus,
  } = useBuilderStore();
  const isSaving = saveStatus === 'saving';
  const [conflict, setConflict] = useState<DraftConflict | null>(null);

  const { copy: copySelected, cut: cutSelected, paste } = useClipboard();

  /** A 409 opens the conflict dialog, everything else is a message */
  const reportError = useCallback((error: unknown, title: string) => {
    if (error instanceof ApiError && error.status === 409 && error.data?.details) {
      setConflict(error.data.details as DraftConflict);
      return;
    }
    // One toast, however often auto-save retries
    toast.error(title, { id: title, description: error instanceof Error ? error.message : 'Unknown error' });
  }, []);

  const save = useCallback(async ({ silent, keepReplaced }: SaveOptions = {}) => {
    const content = serializeEditor(query);
    try {
      setSaveStatus('saving');
      await pageActions.saveDraft(content, keepReplaced);
      setSaveStatus('saved');
      setLastSavedAt(new Date());
      setSavedContent(JSON.stringify(content));
      // The user may have gone on editing while the request was running
      setHasUnsavedChanges(JSON.stringify(serializeEditor(query)) !== JSON.stringify(content));
      if (!silent) toast.success('Draft saved');

      // Reset status after 2 seconds
      setTimeout(() => {
        setSaveStatus('idle');
      }, 2000);
      return true;
    } catch (error) {
      setSaveStatus('error');
      reportError(error, 'Failed to save the draft');
      return false;
    }
  }, [query, pageActions, setSaveStatus, setLastSavedAt, setSavedContent, setHasUnsavedChanges, reportError]);

  /** Save first, if there is anything to save */
  const flush = useCallback(
    async () => !useBuilderStore.getState().hasUnsavedChanges || save({ silent: true }),
    [save],
  );

  const publish = useCallback(async () => {
    if (!(await flush())) return;
    try {
      await pageActions.publish();
      toast.success('Published');
    } catch (error) {
      reportError(error, 'Failed to publish');
    }
  }, [flush, pageActions, reportError]);

  const unpublish = useCallback(async () => {
    try {
      await pageActions.unpublish();
      toast.success('The page is offline. Its content is kept.');
    } catch (error) {
      reportError(error, 'Failed to unpublish');
    }
  }, [pageActions, reportError]);

  const discardDraft = useCallback(async () => {
    // Saved first, so that the discarded state is in the history
    if (!(await flush())) return;
    try {
      replaceContent(await pageActions.discardDraft(), actions, query);
      toast.success('Changes discarded. You can get them back from History.');
    } catch (error) {
      reportError(error, 'Failed to discard the changes');
    }
  }, [flush, pageActions, actions, query, reportError]);

  const restoreRevision = useCallback(async (revisionId: string) => {
    const restore = async (id: string) => {
      if (!(await flush())) return null;
      try {
        const result = await pageActions.restore(id);
        replaceContent(result.content, actions, query);
        return result;
      } catch (error) {
        reportError(error, 'Failed to restore');
        return null;
      }
    };

    const result = await restore(revisionId);
    if (!result) return;
    const { replacedRevisionId } = result;
    toast.success('Restored into the draft. Publish to make it live.', {
      action: replacedRevisionId
        ? { label: 'Undo', onClick: () => void restore(replacedRevisionId) }
        : undefined,
    });
  }, [flush, pageActions, actions, query, reportError]);

  const keepMine = useCallback(async () => {
    if (!conflict) return;
    pageActions.adoptVersion(conflict.version);
    setConflict(null);
    await save({ keepReplaced: true });
  }, [conflict, pageActions, save]);

  const loadTheirs = useCallback(async () => {
    try {
      if (useBuilderStore.getState().hasUnsavedChanges) {
        await api.pages.storeRevision(page.id, serializeEditor(query));
      }
      replaceContent(await pageActions.reload(), actions, query);
      setConflict(null);
      setSaveStatus('idle');
      toast.success('Loaded their version. Yours is in History.');
    } catch (error) {
      // The dialog stays, so that nothing is lost
      toast.error('Failed to load their version', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }, [page.id, query, actions, pageActions, setSaveStatus]);

  // Duplicate selected element with completely fresh IDs
  const duplicateSelected = useCallback(() => {
    if (selected.length === 0) {
      toast.info('No element selected');
      return;
    }

    const nodeId = selected[0];
    
    try {
      // Get the node's parent
      const node = query.node(nodeId).get();
      const parentId = node.data.parent;
      
      if (!parentId) {
        toast.error('Cannot duplicate root element');
        return;
      }

      // Get parent's children to find index
      const parentNode = query.node(parentId).get();
      const siblings = parentNode.data.nodes || [];
      const currentIndex = siblings.indexOf(nodeId);

      const newNodeId = duplicateNode(query, actions, nodeId, parentId, currentIndex + 1);
      actions.selectNode(newNodeId);
      toast.success('Element duplicated');
    } catch (error) {
      console.error('Duplicate error:', error);
      toast.error('Failed to duplicate element');
    }
  }, [selected, query, actions]);

  // Delete selected element
  const deleteSelected = useCallback(() => {
    if (selected.length === 0) {
      toast.info('No element selected');
      return;
    }

    const nodeId = selected[0];
    
    // Check if it's the root element
    const node = query.node(nodeId).get();
    if (!node.data.parent) {
      toast.error('Cannot delete root element');
      return;
    }

    try {
      actions.delete(nodeId);
      toast.success('Element deleted');
    } catch (error) {
      console.error('Delete error:', error);
      toast.error('Failed to delete element');
    }
  }, [selected, query, actions]);

  // Deselect all
  const deselectAll = useCallback(() => {
    actions.selectNode(undefined as unknown as string);
  }, [actions]);

  // Navigate to sibling (up or down)
  const navigateToSibling = useCallback((direction: 'up' | 'down') => {
    if (selected.length === 0) return;

    const nodeId = selected[0];
    const node = query.node(nodeId).get();
    const parentId = node.data.parent;

    if (!parentId) return;

    const parentNode = query.node(parentId).get();
    const siblings = parentNode.data.nodes || [];
    const currentIndex = siblings.indexOf(nodeId);

    let newIndex: number;
    if (direction === 'up') {
      newIndex = currentIndex > 0 ? currentIndex - 1 : siblings.length - 1;
    } else {
      newIndex = currentIndex < siblings.length - 1 ? currentIndex + 1 : 0;
    }

    if (siblings[newIndex]) {
      actions.selectNode(siblings[newIndex]);
    }
  }, [selected, query, actions]);

  // Navigate to parent
  const navigateToParent = useCallback(() => {
    if (selected.length === 0) return;

    const nodeId = selected[0];
    const node = query.node(nodeId).get();
    const parentId = node.data.parent;

    if (parentId && parentId !== 'ROOT') {
      actions.selectNode(parentId);
    }
  }, [selected, query, actions]);

  // Navigate to first child
  const navigateToChild = useCallback(() => {
    if (selected.length === 0) return;

    const nodeId = selected[0];
    const node = query.node(nodeId).get();
    const children = node.data.nodes || [];

    if (children.length > 0) {
      actions.selectNode(children[0]);
    }
  }, [selected, query, actions]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in an input
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        // Allow Escape to blur
        if (e.key === 'Escape') {
          target.blur();
        }
        return;
      }

      // Ctrl+S - Save
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (!isSaving && hasUnsavedChanges) {
          save();
        }
        return;
      }

      // Ctrl+Z - Undo
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (query.history.canUndo()) {
          actions.history.undo();
        }
        return;
      }

      // Ctrl+Y or Ctrl+Shift+Z - Redo
      if (
        ((e.ctrlKey || e.metaKey) && e.key === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'z')
      ) {
        e.preventDefault();
        if (query.history.canRedo()) {
          actions.history.redo();
        }
        return;
      }

      // Ctrl+C - Copy
      if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
        // Selected text is copied by the browser
        if (window.getSelection()?.toString()) return;
        e.preventDefault();
        copySelected();
        return;
      }

      // Ctrl+X - Cut
      if ((e.ctrlKey || e.metaKey) && e.key === 'x') {
        e.preventDefault();
        cutSelected();
        return;
      }

      // Ctrl+V - Paste
      if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
        e.preventDefault();
        paste();
        return;
      }

      // Ctrl+D - Duplicate
      if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }

      // Delete or Backspace - Delete selected
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
        return;
      }

      // Escape - Deselect
      if (e.key === 'Escape') {
        e.preventDefault();
        deselectAll();
        return;
      }

      // Arrow keys for navigation
      if (e.key === 'ArrowUp' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        navigateToSibling('up');
        return;
      }

      if (e.key === 'ArrowDown' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        navigateToSibling('down');
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateToParent();
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateToChild();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    save,
    copySelected,
    cutSelected,
    paste,
    duplicateSelected,
    deleteSelected,
    deselectAll,
    navigateToSibling,
    navigateToParent,
    navigateToChild,
    isSaving,
    hasUnsavedChanges,
    query,
    actions,
  ]);

  const value: BuilderContextValue = {
    page,
    save,
    publish,
    unpublish,
    discardDraft,
    restoreRevision,
    hasConflict: conflict !== null,
    isSaving,
    duplicateSelected,
    deleteSelected,
    deselectAll,
    copySelected,
    cutSelected,
    paste,
    navigateToSibling,
    navigateToParent,
    navigateToChild,
  };

  return (
    <BuilderContext.Provider value={value}>
      {children}
      <ConflictDialog conflict={conflict} onKeepMine={keepMine} onLoadTheirs={loadTheirs} />
    </BuilderContext.Provider>
  );
}

/**
 * Hook to access builder context
 */
export function useBuilderContext() {
  const context = useContext(BuilderContext);
  if (!context) {
    throw new Error('useBuilderContext must be used within a BuilderProvider');
  }
  return context;
}
