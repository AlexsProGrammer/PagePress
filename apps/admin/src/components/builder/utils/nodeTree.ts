// PagePress v0.0.24 - 2026-12-30
// Collecting, cloning and inserting elements together with everything inside them

import type { Node, NodeTree, SerializedNode, SerializedNodes, useEditor } from '@craftjs/core';
import { generateElementId } from '../inspector/sidebar/types';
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

/** Both keys are in use: the inspector tabs do not agree on one */
const METADATA_KEYS = ['metadata', 'elementMetadata'] as const;

interface Metadata {
  elementId?: string;
  customCSS?: string;
}

/**
 * Generate a unique ID for cloned nodes - matches Craft.js format
 */
export function generateNodeId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => chars[byte % chars.length]).join('');
}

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
  const ids = new Map(Object.keys(tree.nodes).map((id) => [id, generateNodeId()]));
  const newId = (id: string) => {
    const mapped = ids.get(id);
    if (!mapped) throw new Error(`Element "${id}" is missing`);
    return mapped;
  };

  const htmlIds = new Map<string, string>();
  const nodes: SerializedNodes = {};

  for (const [oldId, original] of Object.entries(tree.nodes)) {
    const node = structuredClone(original);
    // An element without its own HTML ID is addressed by its node ID
    htmlIds.set(`pp-${oldId}`, `pp-${newId(oldId)}`);

    for (const key of METADATA_KEYS) {
      const metadata = node.props[key] as Metadata | undefined;
      if (!metadata?.elementId) continue;
      const fresh = htmlIds.get(metadata.elementId) ?? generateElementId();
      htmlIds.set(metadata.elementId, fresh);
      metadata.elementId = fresh;
    }

    node.parent = (oldId === tree.rootId ? undefined : newId(node.parent!)) as string;
    node.nodes = (node.nodes ?? []).map(newId);
    node.linkedNodes = Object.fromEntries(
      Object.entries(node.linkedNodes ?? {}).map(([slot, id]) => [slot, newId(id)]),
    );
    nodes[newId(oldId)] = node;
  }

  // Custom CSS may name an ID by hand, also that of another copied element
  const escaped = [...htmlIds.keys()].map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const oldIds = new RegExp(`#(${escaped.join('|')})(?![\\w-])`, 'g');
  for (const node of Object.values(nodes)) {
    for (const key of METADATA_KEYS) {
      const metadata = node.props[key] as Metadata | undefined;
      if (metadata?.customCSS) {
        metadata.customCSS = metadata.customCSS.replace(oldIds, (_match, id: string) => `#${htmlIds.get(id)}`);
      }
    }
  }

  return { rootId: newId(tree.rootId), nodes };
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
  actions: EditorActions,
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
