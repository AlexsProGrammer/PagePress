// Adding blocks by click and keyboard: where a new block goes, and putting it there

import { useCallback } from 'react';
import { useEditor } from '@craftjs/core';
import { toast } from 'sonner';
import { useBuilderStore, type InsertTarget } from '@/stores/builder';
import { useBuilderLayoutStore } from '@/stores/builderLayout';
import type { EditorQuery } from '../utils/nodeTree';
import type { BlockDef } from './catalog';

/** Into the selected container, after the selected block, or at the end of the page */
export function insertTargetFor(query: EditorQuery, selected: string | undefined): InsertTarget {
  const id = selected ?? 'ROOT';
  const node = query.node(id).get();
  const parentId = node.data.parent;
  if (node.data.isCanvas || !parentId) return { parentId: id, index: node.data.nodes.length };
  return { parentId, index: query.node(parentId).get().data.nodes.indexOf(id) + 1 };
}

/** Scroll the canvas and the structure tree to the block, once it is on the screen */
export function revealNode(query: EditorQuery, id: string) {
  requestAnimationFrame(() => query.node(id).get()?.dom?.scrollIntoView?.({ block: 'nearest' }));
}

export function useInsertBlock() {
  const { actions, query } = useEditor();

  return useCallback((block: BlockDef, target?: InsertTarget): string | null => {
    const where = target ?? insertTargetFor(query, query.getEvent('selected').first() as string | undefined);
    const tree = query.parseReactElement(block.element).toNodeTree();
    let reason = '';
    if (!query.node(where.parentId).isDroppable(tree.nodes[tree.rootNodeId]!, (message) => { reason = message; })) {
      toast.error(`"${block.label}" cannot be placed here. ${reason}`.trim());
      return null;
    }
    actions.addNodeTree(tree, where.parentId, where.index);
    actions.selectNode(tree.rootNodeId);
    useBuilderStore.getState().closeQuickInsert();
    useBuilderLayoutStore.getState().addRecent(block.id);
    revealNode(query, tree.rootNodeId);
    return tree.rootNodeId;
  }, [actions, query]);
}
