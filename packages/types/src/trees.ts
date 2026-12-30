// PagePress v0.0.32 - 2026-12-30
// Element trees: section templates, global elements and references to them.
// The builder and the API both cut, copy and join trees with these functions

export interface TreeNode {
  type: string | { resolvedName: string };
  props: Record<string, unknown>;
  parent?: string | null;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  isCanvas?: boolean;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
}

/** An element and all elements inside it. The format of section templates and the clipboard */
export interface ElementTree<N extends TreeNode = TreeNode> {
  rootId: string;
  nodes: Record<string, N>;
}

/** The block that stands for a global element on a page. Its content is stored once, elsewhere */
export const GLOBAL_ELEMENT_TYPE = 'GlobalElement';

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function typeName(node: unknown): string {
  if (!isObject(node)) return '';
  if (typeof node.type === 'string') return node.type;
  return isObject(node.type) && typeof node.type.resolvedName === 'string' ? node.type.resolvedName : '';
}

/** Child IDs of a node: `nodes` first, then `linkedNodes` */
export function childIds(node: unknown): string[] {
  if (!isObject(node)) return [];
  const nodes = Array.isArray(node.nodes) ? node.nodes : [];
  const linked = isObject(node.linkedNodes) ? Object.values(node.linkedNodes) : [];
  return [...nodes, ...linked].filter((id): id is string => typeof id === 'string');
}

export function isElementTree(content: unknown): content is ElementTree {
  return isObject(content) && typeof content.rootId === 'string' && isObject(content.nodes);
}

/**
 * Earlier versions saved only the outer element. One that had children is incomplete:
 * they were never stored
 */
export function isIncompleteElement(content: unknown): boolean {
  return !isElementTree(content) && typeName(content) !== '' && childIds(content).length > 0;
}

// ─── IDs ───────────────────────────────────────────────────────────────

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

/** A node ID in Craft.js format */
export function generateNodeId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => ID_CHARS[byte % ID_CHARS.length]).join('');
}

/** An HTML ID of an element */
export function generateElementId(): string {
  return `el-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 8)}`;
}

// ─── Copies ────────────────────────────────────────────────────────────

/** Both keys are in use in stored content */
const METADATA_KEYS = ['metadata', 'elementMetadata'] as const;

interface Metadata {
  elementId?: string;
  customCSS?: string;
}

/** Copy of a tree with new node IDs and new HTML IDs */
export function cloneTreeWithFreshIds<N extends TreeNode>(tree: ElementTree<N>): ElementTree<N> {
  const ids = new Map(Object.keys(tree.nodes).map((id) => [id, generateNodeId()]));
  const newId = (id: string) => {
    const mapped = ids.get(id);
    if (!mapped) throw new Error(`Element "${id}" is missing`);
    return mapped;
  };

  const htmlIds = new Map<string, string>();
  const nodes: Record<string, N> = {};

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
  const rename = idReplacer(htmlIds);
  for (const node of Object.values(nodes)) {
    for (const key of METADATA_KEYS) {
      const metadata = node.props[key] as Metadata | undefined;
      if (metadata?.customCSS) metadata.customCSS = rename(metadata.customCSS);
    }
  }

  return { rootId: newId(tree.rootId), nodes };
}

/** Rewrites `#old-id` selectors in CSS */
export function idReplacer(ids: Map<string, string>): (css: string) => string {
  if (ids.size === 0) return (css) => css;
  const escaped = [...ids.keys()].map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`#(${escaped.join('|')})(?![\\w-])`, 'g');
  return (css) => css.replace(pattern, (_match, id: string) => `#${ids.get(id)}`);
}

/** The element `rootId` of a document with everything inside it */
export function subtree<N extends TreeNode>(content: Record<string, N>, rootId: string): ElementTree<N> {
  const nodes: Record<string, N> = {};
  const open = [rootId];
  while (open.length > 0) {
    const id = open.pop()!;
    const node = Object.hasOwn(content, id) ? content[id] : undefined;
    if (!node || nodes[id]) continue;
    nodes[id] = node;
    open.push(...childIds(node));
  }
  return { rootId, nodes };
}

// ─── Global element documents ──────────────────────────────────────────

/**
 * The content of a global element is a document like a page. Its ROOT only holds the
 * element in the builder and is not part of what pages show
 */
export function wrapInDocument<N extends TreeNode>(tree: ElementTree<N>): Record<string, TreeNode> {
  const root: TreeNode = {
    type: { resolvedName: 'Container' },
    isCanvas: true,
    props: { display: 'flex', flexDirection: 'column', padding: 0, backgroundColor: 'transparent' },
    displayName: 'Container',
    custom: {},
    hidden: false,
    parent: null,
    nodes: [tree.rootId],
    linkedNodes: {},
  };
  return {
    ...tree.nodes,
    [tree.rootId]: { ...tree.nodes[tree.rootId]!, parent: 'ROOT' },
    ROOT: root,
  };
}

/** The elements of a global element document */
export function documentTrees(content: Record<string, TreeNode>): ElementTree[] {
  return childIds(content.ROOT).filter((id) => content[id]).map((id) => subtree(content, id));
}

// ─── References ────────────────────────────────────────────────────────

/** The global element a node stands for */
export function referencedElement(node: unknown): string | null {
  if (typeName(node) !== GLOBAL_ELEMENT_TYPE || !isObject(node) || !isObject(node.props)) return null;
  const id = node.props.globalElementId;
  return typeof id === 'string' && id ? id : null;
}

/** IDs of the global elements in any content, once for every reference */
export function globalElementRefs(content: unknown): string[] {
  if (Array.isArray(content)) return content.flatMap(globalElementRefs);
  if (!isObject(content)) return [];
  const own = referencedElement(content);
  return own ? [own] : Object.values(content).flatMap(globalElementRefs);
}

/**
 * Replace every reference to `elementId` in a document with a copy of the element's content.
 * `count` is the number of references replaced
 */
export function detachGlobalElement(
  content: Record<string, TreeNode>,
  elementId: string,
  element: Record<string, TreeNode>,
): { content: Record<string, TreeNode>; count: number } {
  const references = Object.keys(content).filter((id) => referencedElement(content[id]) === elementId);
  if (references.length === 0) return { content, count: 0 };

  const result = structuredClone(content);
  for (const reference of references) {
    const parentId = result[reference]!.parent;
    const parent = parentId ? result[parentId] : undefined;
    if (!parent) continue;

    const copies = documentTrees(element).map(cloneTreeWithFreshIds);
    for (const copy of copies) {
      copy.nodes[copy.rootId]!.parent = parentId;
      Object.assign(result, copy.nodes);
    }
    const rootIds = copies.map((copy) => copy.rootId);
    parent.nodes = (parent.nodes ?? []).flatMap((id) => (id === reference ? rootIds : [id]));
    for (const [slot, id] of Object.entries(parent.linkedNodes ?? {})) {
      if (id !== reference) continue;
      if (rootIds[0]) parent.linkedNodes![slot] = rootIds[0];
      else delete parent.linkedNodes![slot];
    }
    delete result[reference];
  }
  return { content: result, count: references.length };
}

// ─── Marks of earlier versions ─────────────────────────────────────────

/** Earlier versions only marked an element as global, in `custom.globalElementId` */
export function markedElements(content: unknown, elementId: string): number {
  if (!isObject(content)) return 0;
  return Object.values(content).filter(
    (node) => isObject(node) && isObject(node.custom) && node.custom.globalElementId === elementId,
  ).length;
}

export function removeMarks(content: Record<string, TreeNode>, elementId: string): Record<string, TreeNode> {
  if (markedElements(content, elementId) === 0) return content;
  const result = structuredClone(content);
  for (const node of Object.values(result)) {
    if (node.custom?.globalElementId !== elementId) continue;
    delete node.custom.globalElementId;
    delete node.custom.globalElementName;
  }
  return result;
}
