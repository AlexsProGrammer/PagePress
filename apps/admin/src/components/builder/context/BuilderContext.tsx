// PagePress v0.0.27 - 2026-12-30
// Builder context for saving, publishing and keyboard shortcuts

import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useEditor } from '@craftjs/core';
import { toast } from 'sonner';
import { useBuilderStore } from '@/stores/builder';
import { ApiError, type DraftConflict, type Page } from '@/api';
import type { PageActions } from '@/hooks/usePageBuilder';
import { controlUsesKey, isTyping } from '../utils/isTyping';
import { duplicateElements, moveElements, wrapElements } from '../utils/selection';
import { copyStyle, pasteStyle } from '../utils/styleClipboard';
import { useSystemPaste } from '../hooks/useSystemPaste';
import { matchShortcut, type ShortcutId } from '../shortcuts';
import { LEFT_PANELS, useBuilderLayoutStore } from '@/stores/builderLayout';
import { useCan } from '@/hooks/useCan';
import { serializeEditor } from '../utils/missingBlocks';
import { useClipboard } from '../hooks/useClipboard';
import { replaceContent } from '../utils/editorContent';
import { ConflictDialog } from '../versions/ConflictDialog';
import { RestoreCopyDialog } from '../versions/RestoreCopyDialog';
import type { Autosave } from '@/hooks/useAutosave';
import { useAuth } from '@/hooks/useAuth';
import { deleteLocalCopy, readLocalCopy, writeLocalCopy, type LocalCopy } from '@/lib/localCopy';
import { maskUnknownBlocks } from '../utils/missingBlocks';
import { componentResolver } from '../resolver';
import type { SerializedNodes } from '@craftjs/core';
import { t } from '@/i18n';

/**
 * Builder context value interface
 */
interface BuilderContextValue {
  /** The page as the server has it */
  page: Page;
  /** Save the draft now, without waiting for autosave. Returns whether it was saved */
  save: (options?: SaveOptions) => Promise<boolean>;
  /** Save and make it live */
  publish: () => Promise<void>;
  unpublish: () => Promise<void>;
  /** Go back to the published content */
  discardDraft: () => Promise<void>;
  /** Put a revision into the draft */
  restoreRevision: (revisionId: string) => Promise<void>;
  /** Whether saving is in progress */
  isSaving: boolean;
  /** Duplicate the selected element */
  duplicateSelected: () => void;
  /** Put the selected elements into a new container */
  wrapSelected: () => void;
  /** Run what a shortcut does, also from the command menu */
  run: (id: ShortcutId) => void;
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
  /** No success message */
  silent?: boolean;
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
  autosave: Autosave;
}

const SAVE_ERROR = t('Failed to save the draft');

/** Network trouble and server errors pass; a refused request stays refused */
function canRetry(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 408 || error.status === 429;
}

/**
 * Provider component that wraps the builder and provides save/action context
 */
export function BuilderProvider({ children, page, pageActions, autosave }: BuilderProviderProps) {
  const { query, actions, selected } = useEditor((state) => ({
    selected: Array.from(state.events.selected),
  }));

  const { setSaveStatus, setSavedContent, savedContent, saveStatus } = useBuilderStore();
  const isSaving = saveStatus === 'saving';
  const [conflict, setConflict] = useState<DraftConflict | null>(null);
  const [localCopy, setLocalCopy] = useState<LocalCopy | null>(null);

  const { copy: copySelected, cut: cutSelected, paste } = useClipboard();

  const { user } = useAuth();
  const copyKey = `${user?.id}:${page.id}`;

  // The autosave controller outlives renders, so it reads these through refs
  const queryRef = useRef(query);
  const versionRef = useRef(page.version!);
  /** The next save keeps the draft it replaces, after a conflict */
  const keepReplaced = useRef(false);
  /** A request may have reached the server although it failed here */
  const unsure = useRef(false);
  useEffect(() => {
    queryRef.current = query;
    versionRef.current = page.version!;
  });

  /** A 409 opens the conflict dialog, everything else is a message */
  const reportError = useCallback((error: unknown, title: string) => {
    if (error instanceof ApiError && error.status === 409 && error.data?.details) {
      autosave.pause();
      setConflict(error.data.details as DraftConflict);
      return;
    }
    const tooLarge = error instanceof ApiError && error.status === 413;
    // One toast, however often auto-save retries
    toast.error(title, {
      id: title,
      description: tooLarge
        ? t('This page is too large to save. The limit is 10 MB; large images belong in the media library.')
        : error instanceof Error ? error.message : t('Unknown error'),
    });
  }, [autosave]);

  useEffect(() => autosave.connect({
    save: async () => {
      const content = serializeEditor(queryRef.current);
      const json = JSON.stringify(content);
      // Undone back to what is saved: nothing to send
      if (!keepReplaced.current && !unsure.current && json === useBuilderStore.getState().savedContent) return;
      try {
        await pageActions.saveDraft(content, keepReplaced.current || undefined);
      } catch (error) {
        unsure.current = true;
        throw error;
      }
      unsure.current = false;
      keepReplaced.current = false;
      setSavedContent(json);
      toast.dismiss(SAVE_ERROR);
    },
    onStatus: setSaveStatus,
    onError: (error) => reportError(error, SAVE_ERROR),
    canRetry,
    backup: () => void writeLocalCopy(copyKey, {
      content: serializeEditor(queryRef.current),
      editedAt: Date.now(),
      baseVersion: versionRef.current,
    }),
    onClean: () => void deleteLocalCopy(copyKey),
  }), [autosave, pageActions, copyKey, reportError, setSaveStatus, setSavedContent]);

  const save = useCallback(async ({ silent }: SaveOptions = {}) => {
    if (!autosave.isDirty()) return true;
    const saved = await autosave.flush();
    if (saved && !silent) toast.success(t('Draft saved'));
    return saved;
  }, [autosave]);

  const flush = useCallback(() => autosave.flush(), [autosave]);

  // Once the page is on the canvas, offer what an earlier visit could not save
  const isLoaded = savedContent !== null;
  const lookedForCopy = useRef(false);
  useEffect(() => {
    if (!isLoaded || lookedForCopy.current) return;
    lookedForCopy.current = true;
    void readLocalCopy(copyKey).then((copy) => {
      if (!copy) return;
      // Same version: nobody has saved since. Otherwise the later edit counts as newer
      const newer = copy.baseVersion === page.version || copy.editedAt > new Date(page.updatedAt).getTime();
      if (JSON.stringify(copy.content) === useBuilderStore.getState().savedContent) {
        void deleteLocalCopy(copyKey);
      } else if (newer) {
        setLocalCopy(copy);
      }
    });
  }, [isLoaded, copyKey, page.version, page.updatedAt]);

  const restoreCopy = useCallback(() => {
    if (!localCopy) return;
    // If somebody else has saved since, saving now reports a conflict
    pageActions.adoptVersion(localCopy.baseVersion);
    const nodes = localCopy.content as unknown as SerializedNodes;
    actions.clearEvents();
    actions.deserialize(JSON.stringify(maskUnknownBlocks(nodes, componentResolver)));
    autosave.change();
    setLocalCopy(null);
  }, [localCopy, pageActions, actions, autosave]);

  const discardCopy = useCallback(() => {
    void deleteLocalCopy(copyKey);
    setLocalCopy(null);
  }, [copyKey]);

  const publish = useCallback(async () => {
    if (!(await flush())) return;
    try {
      await pageActions.publish();
      toast.success(t('Published'));
    } catch (error) {
      reportError(error, t('Failed to publish'));
    }
  }, [flush, pageActions, reportError]);

  const unpublish = useCallback(async () => {
    try {
      await pageActions.unpublish();
      toast.success(t('The page is offline. Its content is kept.'));
    } catch (error) {
      reportError(error, t('Failed to unpublish'));
    }
  }, [pageActions, reportError]);

  const discardDraft = useCallback(async () => {
    // Saved first, so that the discarded state is in the history
    if (!(await flush())) return;
    autosave.pause();
    try {
      replaceContent(await pageActions.discardDraft(), actions, query);
      autosave.reset();
      toast.success(t('Changes discarded. You can get them back from History.'));
    } catch (error) {
      reportError(error, t('Failed to discard the changes'));
    } finally {
      autosave.resume();
    }
  }, [flush, autosave, pageActions, actions, query, reportError]);

  const restoreRevision = useCallback(async (revisionId: string) => {
    const restore = async (id: string) => {
      if (!(await flush())) return null;
      autosave.pause();
      try {
        const result = await pageActions.restore(id);
        replaceContent(result.content, actions, query);
        autosave.reset();
        return result;
      } catch (error) {
        reportError(error, t('Failed to restore'));
        return null;
      } finally {
        autosave.resume();
      }
    };

    const result = await restore(revisionId);
    if (!result) return;
    const { replacedRevisionId } = result;
    toast.success(t('Restored into the draft. Publish to make it live.'), {
      action: replacedRevisionId
        ? { label: t('Undo'), onClick: () => void restore(replacedRevisionId) }
        : undefined,
    });
  }, [flush, autosave, pageActions, actions, query, reportError]);

  const keepMine = useCallback(async () => {
    if (!conflict) return;
    pageActions.adoptVersion(conflict.version);
    setConflict(null);
    keepReplaced.current = true;
    // Also after a conflict from publishing, where nothing was waiting to be saved
    autosave.change();
    autosave.resume();
    await save();
  }, [conflict, pageActions, autosave, save]);

  const loadTheirs = useCallback(async () => {
    try {
      if (autosave.isDirty()) {
        await pageActions.storeRevision(serializeEditor(query));
      }
      replaceContent(await pageActions.reload(), actions, query);
      autosave.reset();
      autosave.resume();
      unsure.current = false;
      setConflict(null);
      toast.success(t('Loaded their version. Yours is in History.'));
    } catch (error) {
      // The dialog stays, so that nothing is lost
      toast.error(t('Failed to load their version'), {
        description: error instanceof Error ? error.message : t('Unknown error'),
      });
    }
  }, [query, actions, pageActions, autosave]);

  // Duplicate the selected elements, with fresh IDs
  const duplicateSelected = useCallback(() => {
    try {
      const count = duplicateElements(query, actions);
      if (count === 0) toast.info(t('No element selected'));
      else toast.success(count === 1 ? t('Element duplicated') : t('{{count}} elements duplicated', { count: count }));
    } catch (error) {
      console.error('Duplicate error:', error);
      toast.error(error instanceof Error ? error.message : t('Failed to duplicate element'));
    }
  }, [query, actions]);

  const wrapSelected = useCallback(() => {
    try {
      const refusal = wrapElements(query, actions);
      if (refusal) toast.error(refusal);
    } catch (error) {
      console.error('Wrap error:', error);
      toast.error(t('Failed to wrap the elements'));
    }
  }, [query, actions]);

  // Delete the selected elements
  const deleteSelected = useCallback(() => {
    const ids = [...query.getEvent('selected').all()];
    if (ids.length === 0) {
      toast.info(t('No element selected'));
      return;
    }
    if (ids.includes('ROOT')) {
      toast.error(t('Cannot delete root element'));
      return;
    }

    try {
      // Deleting a container deletes what is in it, so only the outer ones are named
      const outer = ids.filter((id) => !query.node(id).ancestors(true).some((up) => ids.includes(up)));
      actions.delete(outer);
      toast.success(outer.length === 1 ? t('Element deleted') : t('{{count}} elements deleted', { count: outer.length }));
    } catch (error) {
      console.error('Delete error:', error);
      toast.error(t('Failed to delete element'));
    }
  }, [query, actions]);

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

  // Ctrl+S saves from anywhere. In the capture phase, because the code editor and some
  // fields stop the event before it bubbles to the window
  useEffect(() => {
    const handleSaveKey = (e: KeyboardEvent) => {
      if (matchShortcut(e) !== 'save') return;
      e.preventDefault();
      e.stopPropagation();
      void save();
    };
    window.addEventListener('keydown', handleSaveKey, true);
    return () => window.removeEventListener('keydown', handleSaveKey, true);
  }, [save]);

  const canWriteCode = useCan('code.write');
  const canEditTheme = useCan('theme.update');
  const canReadMedia = useCan('media.read');
  useSystemPaste(paste);

  const run = useCallback((id: ShortcutId) => {
    const builder = useBuilderStore.getState();
    const selectedId = () => query.getEvent('selected').first() as string | undefined;
    const panel = (name: (typeof LEFT_PANELS)[number], allowed = true) => {
      if (allowed) useBuilderLayoutStore.getState().togglePanel(name);
    };

    switch (id) {
      case 'save': void save(); break;
      case 'copy': copySelected(); break;
      case 'cut': cutSelected(); break;
      case 'paste': paste(); break;
      case 'duplicate': duplicateSelected(); break;
      case 'copyStyle': if (copyStyle(query)) toast.success(t('Style copied')); break;
      case 'pasteStyle': {
        const count = pasteStyle(query, actions, canWriteCode);
        if (count === null) toast.info(t('No style copied'));
        else if (count > 0) toast.success(t('Style pasted'));
        break;
      }
      case 'undo': if (query.history.canUndo()) actions.history.undo(); break;
      case 'redo': if (query.history.canRedo()) actions.history.redo(); break;
      case 'previous': navigateToSibling('up'); break;
      case 'next': navigateToSibling('down'); break;
      case 'parent': navigateToParent(); break;
      case 'child': navigateToChild(); break;
      case 'moveUp': moveElements(query, actions, 'up'); break;
      case 'moveDown': moveElements(query, actions, 'down'); break;
      case 'wrap': wrapSelected(); break;
      case 'delete': deleteSelected(); break;
      case 'editText': {
        // Text blocks start editing on a double click
        const current = selectedId();
        if (current) query.node(current).get().dom?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        break;
      }
      case 'escape': {
        if (builder.editingNodeId) {
          builder.setEditingNodeId(null);
          break;
        }
        const current = selectedId();
        const parentId = current ? query.node(current).get().data.parent : null;
        if (parentId && parentId !== 'ROOT') actions.selectNode(parentId);
        else deselectAll();
        break;
      }
      case 'insert': builder.openQuickInsert(); break;
      case 'commands': builder.setDialog('commands'); break;
      case 'preview': builder.setPreviewMode(!builder.isPreviewMode); break;
      case 'panelAdd': panel('add'); break;
      case 'panelStructure': panel('structure'); break;
      case 'panelTemplates': panel('templates'); break;
      case 'panelMedia': panel('media', canReadMedia); break;
      case 'panelTheme': panel('theme', canEditTheme); break;
      case 'help': builder.setDialog('shortcuts'); break;
    }
  }, [
    query, actions, save, copySelected, cutSelected, paste, duplicateSelected, wrapSelected, deleteSelected,
    deselectAll, navigateToSibling, navigateToParent, navigateToChild, canWriteCode, canEditTheme, canReadMedia,
  ]);

  // Keyboard shortcuts, from the list in shortcuts.ts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) {
        // Escape leaves a field; the code editor has its own use for it
        const target = e.target as HTMLElement;
        if (e.key === 'Escape' && !target.closest('[data-code-panel], .monaco-editor')) target.blur();
        return;
      }
      if (e.defaultPrevented || controlUsesKey(e.target, e.key)) return;

      const id = matchShortcut(e);
      // Saving has its own listener above
      if (!id || id === 'save') return;
      // The preview shows the page; nothing on it can be changed
      if (useBuilderStore.getState().isPreviewMode && id !== 'preview') return;
      // Paste is left to the browser, which then hands over the system clipboard
      if (id === 'paste') return;
      // Selected text is copied by the browser
      if (id === 'copy' && window.getSelection()?.toString()) return;

      e.preventDefault();
      run(id);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [run]);

  const value: BuilderContextValue = {
    page,
    save,
    publish,
    unpublish,
    discardDraft,
    restoreRevision,
    isSaving,
    duplicateSelected,
    wrapSelected,
    run,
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
      <RestoreCopyDialog copy={localCopy} onRestore={restoreCopy} onDiscard={discardCopy} />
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
