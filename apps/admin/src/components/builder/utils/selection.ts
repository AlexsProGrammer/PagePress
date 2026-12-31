// What can be done with one or several selected elements. Each action is one undo step

import { createElement } from 'react';
import { Element } from '@craftjs/core';
import { componentResolver } from '../resolver';
import { collectTree, insertTree, type EditorActions, type EditorQuery } from './nodeTree';
import { t } from '@/i18n';

/** The selected elements without the page itself and without those inside another selected one */
export function outerSelection(query: EditorQuery): string[] {
  const ids = [...query.getEvent('selected').all()].filter((id) => id !== 'ROOT' && query.node(id).get());
  return ids.filter((id) => !query.node(id).ancestors(true).some((up) => ids.includes(up)));
}

const siblingsOf = (query: EditorQuery, parentId: string) => query.node(parentId).get().data.nodes;

/** In the order they have in their parent. Null if they are not all in one parent */
function inOneParent(query: EditorQuery, ids: string[]): { parentId: string; ids: string[] } | null {
  const parentId = ids[0] ? query.node(ids[0]).get().data.parent : null;
  if (!parentId || ids.some((id) => query.node(id).get().data.parent !== parentId)) return null;
  const siblings = siblingsOf(query, parentId);
  return { parentId, ids: [...ids].sort((a, b) => siblings.indexOf(a) - siblings.indexOf(b)) };
}

export function duplicateElements(query: EditorQuery, actions: EditorActions): number {
  const ids = outerSelection(query);
  const copies: string[] = [];
  for (const id of ids) {
    const parentId = query.node(id).get().data.parent!;
    const index = siblingsOf(query, parentId).indexOf(id) + 1;
    copies.push(insertTree(query, copies.length ? actions.history.merge() : actions, collectTree(query, id), parentId, index));
  }
  if (copies.length === 1) actions.selectNode(copies[0]);
  else if (copies.length > 1) actions.selectNode(copies);
  return copies.length;
}

export function moveElements(query: EditorQuery, actions: EditorActions, direction: 'up' | 'down'): void {
  const selection = inOneParent(query, outerSelection(query));
  if (!selection) return;
  const { parentId, ids } = selection;
  const ordered = direction === 'up' ? ids : [...ids].reverse();
  let moved = false;
  for (const id of ordered) {
    const siblings = siblingsOf(query, parentId);
    const index = siblings.indexOf(id);
    const neighbour = siblings[direction === 'up' ? index - 1 : index + 1];
    // The edge, or another element of the selection that could not move
    if (!neighbour || ids.includes(neighbour)) continue;
    (moved ? actions.history.merge() : actions).move(id, parentId, direction === 'up' ? index - 1 : index + 2);
    moved = true;
  }
}

/** Puts the selected elements into a new container. Returns why that is not possible */
export function wrapElements(query: EditorQuery, actions: EditorActions): string | null {
  const selected = outerSelection(query);
  if (selected.length === 0) return t('No element selected');
  const selection = inOneParent(query, selected);
  if (!selection) return t('Only elements next to each other in the same parent can be wrapped together');
  const { parentId, ids } = selection;

  const tree = query.parseReactElement(createElement(Element, { is: componentResolver.Container, canvas: true })).toNodeTree();
  const container = tree.nodes[tree.rootNodeId]!;
  let reason = '';
  if (!query.node(parentId).isDroppable(container, (message) => { reason = message; })) {
    return `A container cannot be placed here. ${reason}`.trim();
  }

  actions.addNodeTree(tree, parentId, siblingsOf(query, parentId).indexOf(ids[0]!));
  for (const [index, id] of ids.entries()) {
    if (!query.node(id).isDraggable() || !query.node(tree.rootNodeId).isDroppable(id)) {
      actions.history.undo();
      return t('This element cannot be wrapped in a container');
    }
    actions.history.merge().move(id, tree.rootNodeId, index);
  }
  actions.selectNode(tree.rootNodeId);
  return null;
}
