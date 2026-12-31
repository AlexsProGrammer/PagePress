// PagePress v0.0.24 - 2026-12-30
// Copy, cut and paste of elements with everything inside them

import { useCallback, useSyncExternalStore } from 'react';
import { useEditor } from '@craftjs/core';
import { toast } from 'sonner';
import { hasClipboard, readClipboard, subscribeClipboard, writeClipboard } from '../utils/clipboard';
import { collectTree, insertTree, InsertRefusedError, type SerializedTree } from '../utils/nodeTree';
import { t } from '@/i18n';

export function useClipboard() {
  const { query, actions } = useEditor();
  const canPaste = useSyncExternalStore(subscribeClipboard, hasClipboard);

  /** Store the element; false if that did not work */
  const store = useCallback(
    (nodeId: string): boolean => {
      try {
        writeClipboard(collectTree(query, nodeId));
        return true;
      } catch (error) {
        console.error('Copy error:', error);
        toast.error(t('Failed to copy element'));
        return false;
      }
    },
    [query],
  );

  const copy = useCallback(() => {
    const nodeId = query.getEvent('selected').first() as string | undefined;
    if (!nodeId) return;
    if (query.node(nodeId).isRoot()) {
      toast.error(t('Cannot copy root element'));
      return;
    }
    if (store(nodeId)) toast.success(t('Element copied'));
  }, [query, store]);

  const cut = useCallback(() => {
    const nodeId = query.getEvent('selected').first() as string | undefined;
    if (!nodeId) return;
    if (!query.node(nodeId).isDeletable()) {
      toast.error(t('This element cannot be cut'));
      return;
    }
    // Delete only what is safely stored
    if (!store(nodeId)) return;
    actions.delete(nodeId);
    toast.success(t('Element cut'));
  }, [query, actions, store]);

  /** Without a tree, the element copied in this browser */
  const paste = useCallback((given?: SerializedTree) => {
    let tree: SerializedTree | null;
    try {
      tree = given ?? readClipboard();
    } catch (error) {
      console.error('Clipboard error:', error);
      toast.error(t('The clipboard content cannot be read. Copy the element again.'));
      return;
    }
    if (!tree) {
      toast.info(t('Nothing to paste'));
      return;
    }

    const selected = (query.getEvent('selected').first() as string | undefined) ?? 'ROOT';
    const { data } = query.node(selected).get();
    const targets: Array<{ parentId: string; index: number }> = [];

    // Inside a selected container; but a copy of the container itself goes after it
    if (data.isCanvas && selected !== tree.rootId) {
      targets.push({ parentId: selected, index: data.nodes.length });
    }
    if (data.parent) {
      const siblings = query.node(data.parent).get().data.nodes;
      const position = siblings.indexOf(selected);
      targets.push({ parentId: data.parent, index: position < 0 ? siblings.length : position + 1 });
    }

    let refusal = t('This element cannot be pasted here');
    for (const { parentId, index } of targets) {
      try {
        const newId = insertTree(query, actions, tree, parentId, index);
        actions.selectNode(newId);
        toast.success(t('Element pasted'));
        return true;
      } catch (error) {
        if (!(error instanceof InsertRefusedError)) {
          console.error('Paste error:', error);
          toast.error(t('Failed to paste element'));
          return;
        }
        refusal = error.message;
      }
    }
    toast.error(refusal);
  }, [query, actions]);

  return { copy, cut, paste, canPaste };
}
