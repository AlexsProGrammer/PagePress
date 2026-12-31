// PagePress v0.0.32 - 2026-12-30
// Making an element global, putting a reference on the page, and detaching it again.
// Each is one undo step

import { useCallback } from 'react';
import { useEditor, type SerializedNodes } from '@craftjs/core';
import { toast } from 'sonner';
import { documentTrees, GLOBAL_ELEMENT_TYPE, referencedElement } from '@pagepress/types';
import { api } from '@/api';
import { restoreNode } from '../utils/missingBlocks';
import {
  collectTree, generateNodeId, insertAfterSelection, insertTree, type SerializedTree,
} from '../utils/nodeTree';
import { t } from '@/i18n';

/** A tree of one node that stands for a global element */
export function referenceTree(globalElementId: string, hidden = false): SerializedTree {
  const rootId = generateNodeId();
  return {
    rootId,
    nodes: {
      [rootId]: {
        type: { resolvedName: GLOBAL_ELEMENT_TYPE },
        isCanvas: false,
        props: { globalElementId },
        displayName: 'Global Element',
        custom: {},
        hidden,
        parent: null,
        nodes: [],
        linkedNodes: {},
      },
    },
  };
}

function message(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

export function useGlobalElementActions() {
  const { query, actions } = useEditor();

  /** Where a node is. Null if it has gone while a request was under way */
  const placeOf = useCallback((nodeId: string) => {
    if (!query.getNodes()[nodeId]) return null;
    const node = query.node(nodeId).get();
    const parentId = node.data.parent;
    if (!parentId) return null;
    return { parentId, index: query.node(parentId).get().data.nodes.indexOf(nodeId), hidden: node.data.hidden };
  }, [query]);

  const makeGlobal = useCallback(async (nodeId: string, name: string, sourcePageId?: string) => {
    try {
      const { globalElement } = await api.globalElements.create({
        name,
        tree: collectTree(query, nodeId),
        sourcePageId,
      });
      const place = placeOf(nodeId);
      if (!place) return;
      const reference = referenceTree(globalElement.id, place.hidden);
      const newId = insertTree(query, actions, reference, place.parentId, place.index);
      actions.history.merge().delete(nodeId);
      actions.selectNode(newId);
      toast.success(t('"{{name}}" is now a global element', { name: name }));
    } catch (error) {
      toast.error(t('Failed to make the element global'), { description: message(error) });
    }
  }, [query, actions, placeOf]);

  const detach = useCallback(async (nodeId: string) => {
    const elementId = referencedElement(restoreNode(query.node(nodeId).toSerializedNode()));
    if (!elementId) return;
    try {
      const { globalElement } = await api.globalElements.get(elementId);
      const place = placeOf(nodeId);
      if (!place) return;

      const trees = documentTrees(globalElement.contentJson as unknown as SerializedNodes) as SerializedTree[];
      const inserted = trees.map((tree, i) => insertTree(
        query,
        // The first insert starts the undo step, everything after it joins it
        i === 0 ? actions : actions.history.merge(),
        tree,
        place.parentId,
        place.index + i,
      ));
      if (inserted.length > 0) actions.history.merge().delete(nodeId);
      else actions.delete(nodeId);
      if (inserted[0]) actions.selectNode(inserted[0]);
      toast.success(t('Detached. Changes to the global element no longer apply here.'));
    } catch (error) {
      toast.error(t('Failed to detach the element'), { description: message(error) });
    }
  }, [query, actions, placeOf]);

  const insertReference = useCallback((elementId: string, name: string) => {
    try {
      actions.selectNode(insertAfterSelection(query, actions, referenceTree(elementId)));
      toast.success(t('Inserted "{{name}}"', { name: name }));
    } catch (error) {
      toast.error(t('Failed to insert the element'), { description: message(error) });
    }
  }, [query, actions]);

  return { makeGlobal, detach, insertReference };
}
