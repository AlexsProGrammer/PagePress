// PagePress v0.0.24 - 2026-12-30
// Collecting, cloning and inserting elements together with everything inside them

import type { Node, NodeTree, SerializedNode, SerializedNodes, useEditor } from '@craftjs/core';
import {
  cloneTreeWithFreshIds as cloneElementTree,
  generateNodeId,
  isElementTree,
} from '@pagepress/types';
import { maskUnknownBlocks, restoreNode } from './missingBlocks';

type Editor = ReturnType<typeof useEditor>;
export type EditorQuery = Editor['query'];
export type EditorActions = Editor['actions'];

/** An element and all elements inside it */
export interface SerializedTree {
  rootId: string;
  nodes: SerializedNodes;
}

/** The target does not accept the element */
export class InsertRefusedError extends Error {}

/** A new node ID */
export { generateNodeId };

function childIds(node: SerializedNode): string[] {
  return [...(node.nodes ?? []), ...Object.values(node.linkedNodes ?? {})];
}

/**
 * The element and everything inside it. Throws if any part cannot be read,
 * so that nothing is ever copied incompletely.
 */
export function collectTree(query: EditorQuery, rootId: string): SerializedTree {
  const nodes: SerializedNodes = {};

  const collect = (id: string) => {
    if (nodes[id]) throw new Error(`Element "${id}" appears more than once`);
    const node = restoreNode(query.node(id).toSerializedNode());
    nodes[id] = node;
    childIds(node).forEach(collect);
  };

  collect(rootId);
  return { rootId, nodes };
}

/**
 * Copy of a tree with new node IDs and new HTML IDs
 */
export function cloneTreeWithFreshIds(tree: SerializedTree): SerializedTree {
  return cloneElementTree(tree);
}

/** Editor nodes for a tree, ready for `actions.addNodeTree` */
function parseTree(query: EditorQuery, tree: SerializedTree): NodeTree {
  const masked = maskUnknownBlocks(tree.nodes, query.getOptions().resolver);
  const nodes: Record<string, Node> = {};
  for (const [id, serialized] of Object.entries(masked)) {
    nodes[id] = query.parseSerializedNode(serialized).toNode((node) => {
      node.id = id;
    });
  }
  return { rootNodeId: tree.rootId, nodes };
}

/**
 * Insert a copy of a tree as one undo step. Returns the ID of the new element,
 * or throws InsertRefusedError if the Craft.js rules do not allow it.
 */
export function insertTree(
  query: EditorQuery,
  actions: Pick<EditorActions, 'addNodeTree'>,
  tree: SerializedTree,
  parentId: string,
  index: number,
): string {
  const nodeTree = parseTree(query, cloneTreeWithFreshIds(tree));
  const element = nodeTree.nodes[nodeTree.rootNodeId]!;
  const parent = query.node(parentId);

  let reason = '';
  if (!parent.isDroppable(element, (message) => { reason = message; })) {
    throw new InsertRefusedError(
      `"${element.data.displayName}" cannot be placed in "${parent.get().data.displayName}". ${reason}`.trim(),
    );
  }

  actions.addNodeTree(nodeTree, parentId, index);
  return nodeTree.rootNodeId;
}

/**
 * Create a duplicate of a node, including its children, with fresh IDs
 */
export function duplicateNode(
  query: EditorQuery,
  actions: EditorActions,
  nodeId: string,
  parentId: string,
  index: number,
): string {
  return insertTree(query, actions, collectTree(query, nodeId), parentId, index);
}

/** Insert a copy of a tree into the selected container, after the selected element, or at the end of the page */
export function insertAfterSelection(query: EditorQuery, actions: EditorActions, tree: SerializedTree): string {
  const selected = query.getEvent('selected').first() as string | undefined;
  const node = query.node(selected ?? 'ROOT').get();
  const parentId = node.data.parent;
  if (node.data.isCanvas || !parentId) return insertTree(query, actions, tree, selected ?? 'ROOT', node.data.nodes.length);
  return insertTree(query, actions, tree, parentId, query.node(parentId).get().data.nodes.indexOf(selected!) + 1);
}

/** What a section template inserts. Of an entry of an earlier version only the element itself */
export function templateTree(content: Record<string, unknown>): SerializedTree {
  if (isElementTree(content)) return content as unknown as SerializedTree;
  const element = content as unknown as SerializedNode;
  const rootId = generateNodeId();
  return { rootId, nodes: { [rootId]: { ...element, nodes: [], linkedNodes: {}, parent: null } } };
}
