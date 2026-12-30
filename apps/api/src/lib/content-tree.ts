// PagePress v0.0.24 - 2026-12-30
// Checks and repairs the Craft.js element tree of pages and templates

import { childIds, isElementTree, typeName } from '@pagepress/types';
import { unprocessable } from './errors.js';

type JsonObject = Record<string, unknown>;

const ROOT = 'ROOT';
/** How many problems are spelled out in an error message */
const SHOWN_PROBLEMS = 10;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function lookup(tree: JsonObject, id: string): JsonObject | undefined {
  const node = Object.hasOwn(tree, id) ? tree[id] : undefined;
  return isObject(node) ? node : undefined;
}

/** IDs that can be reached from ROOT without going through `skip` */
function reachable(tree: JsonObject, skip?: string): Set<string> {
  const seen = new Set<string>();
  const open = [ROOT];
  while (open.length > 0) {
    const id = open.pop()!;
    const node = lookup(tree, id);
    if (!node || id === skip || seen.has(id)) continue;
    seen.add(id);
    open.push(...childIds(node));
  }
  return seen;
}

/**
 * All structural problems of a tree, as readable sentences. An empty list means valid.
 */
export function validateTree(content: unknown): string[] {
  if (!isObject(content)) return ['The content is not an object'];
  // A page nobody has built yet
  if (Object.keys(content).length === 0) return [];
  if (!lookup(content, ROOT)) return ['The ROOT element is missing'];

  const problems: string[] = [];
  /** Child ID to the elements that list it */
  const parents = new Map<string, string[]>();

  for (const [id, node] of Object.entries(content)) {
    if (!isObject(node) || !typeName(node) || !isObject(node.props)) {
      problems.push(`Element "${id}" has no type or no properties`);
      continue;
    }
    if (node.nodes !== undefined && (!Array.isArray(node.nodes) || node.nodes.some((c) => typeof c !== 'string'))) {
      problems.push(`Element "${id}" has a damaged list of children`);
    }
    if (
      node.linkedNodes !== undefined &&
      (!isObject(node.linkedNodes) || Object.values(node.linkedNodes).some((c) => typeof c !== 'string'))
    ) {
      problems.push(`Element "${id}" has damaged linked elements`);
    }
    for (const child of childIds(node)) {
      if (!lookup(content, child)) {
        problems.push(`Element "${id}" contains "${child}", which does not exist`);
        continue;
      }
      parents.set(child, [...(parents.get(child) ?? []), id]);
    }
  }

  if (parents.has(ROOT)) problems.push('The ROOT element is inside another element');
  if (lookup(content, ROOT)!.parent) problems.push('The ROOT element has a parent');

  const connected = reachable(content);

  for (const [id, node] of Object.entries(content)) {
    if (id === ROOT || !isObject(node)) continue;
    const listedIn = parents.get(id) ?? [];

    if (listedIn.length > 1) {
      problems.push(`Element "${id}" is listed more than once (in ${listedIn.map((p) => `"${p}"`).join(', ')})`);
    } else if (listedIn.length === 1 && node.parent !== listedIn[0]) {
      problems.push(`Element "${id}" is inside "${listedIn[0]}" but names "${String(node.parent)}" as its parent`);
    }

    if (!connected.has(id)) {
      problems.push(`Element "${id}" is not connected to ROOT${isInLoop(parents, id) ? ' (it is part of a loop)' : ''}`);
    }
  }

  return problems;
}

function isInLoop(parents: Map<string, string[]>, start: string): boolean {
  const seen = new Set<string>();
  let id: string | undefined = start;
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    id = parents.get(id)?.[0];
  }
  return id === start;
}

function refuse(problems: string[]): void {
  if (problems.length === 0) return;

  const more = problems.length - SHOWN_PROBLEMS;
  const list = problems.slice(0, SHOWN_PROBLEMS).join('; ') + (more > 0 ? `; and ${more} more` : '');
  throw unprocessable(`The page structure is damaged: ${list}`, problems);
}

/** Throw 422 if content may not be stored */
export function assertValidTree(content: unknown): void {
  refuse(validateTree(content));
}

/** The problems of a section template, `{ rootId, nodes }`. Checked like a page */
function validateElementTree(content: unknown): string[] {
  if (!isElementTree(content)) return ['The content is not an element with its children ({ rootId, nodes })'];
  const { rootId, nodes } = content;
  if (!Object.hasOwn(nodes, rootId)) return [`The element "${rootId}" is missing`];
  if (rootId !== ROOT && Object.hasOwn(nodes, ROOT)) return ['The ROOT element of a page cannot be part of a template'];

  // Under the name ROOT, the rules for pages apply
  const rename = (id: unknown) => (id === rootId ? ROOT : id);
  const document = Object.fromEntries(Object.entries(nodes).map(([id, node]) => [
    rename(id),
    isObject(node) ? { ...node, parent: id === rootId ? undefined : rename(node.parent) } : node,
  ]));
  return validateTree(document);
}

/**
 * Throw 422 if a section template may not be stored. Exports of earlier versions hold a
 * single element without its children; `allowSingleNode` accepts those
 */
export function assertElementTree(content: unknown, options: { allowSingleNode?: boolean } = {}): void {
  if (options.allowSingleNode && !isElementTree(content) && typeName(content) && isObject(content) && isObject(content.props)) return;
  refuse(validateElementTree(content));
}

export interface RepairResult {
  content: JsonObject;
  /** What was changed. Empty if nothing had to be done */
  changes: string[];
}

/**
 * A valid copy of a tree: removes repeated and missing children, corrects `parent`
 * and drops elements that are not connected to ROOT. Returns the input unchanged
 * if there is no ROOT to start from.
 */
export function repairTree(content: JsonObject): RepairResult {
  const tree = structuredClone(content);
  const changes: string[] = [];
  const root = lookup(tree, ROOT);
  if (!root) return { content: tree, changes };

  if (root.parent) {
    delete root.parent;
    changes.push('Removed the parent of ROOT');
  }

  const kept = new Set<string>([ROOT]);

  /** Whether `parentId` gets to keep `childId` */
  const claim = (parentId: string, childId: unknown): childId is string => {
    if (typeof childId !== 'string' || !lookup(tree, childId)) {
      changes.push(`Removed the missing child "${String(childId)}" from "${parentId}"`);
      return false;
    }
    if (kept.has(childId)) {
      changes.push(`Removed a repeated entry for "${childId}" from "${parentId}"`);
      return false;
    }
    // Listed twice: the element named in `parent` wins, if it can be reached another way
    const named = lookup(tree, childId)!.parent;
    if (typeof named === 'string' && named !== parentId) {
      const owner = lookup(tree, named);
      if (owner && childIds(owner).includes(childId) && reachable(tree, childId).has(named)) {
        changes.push(`Removed a repeated entry for "${childId}" from "${parentId}"`);
        return false;
      }
    }
    return true;
  };

  const adopt = (parentId: string, childId: string): void => {
    const child = lookup(tree, childId)!;
    kept.add(childId);
    if (child.parent !== parentId) {
      changes.push(`Set the parent of "${childId}" to "${parentId}"`);
      child.parent = parentId;
    }
    visit(childId);
  };

  const visit = (id: string): void => {
    const node = lookup(tree, id)!;

    if (node.nodes !== undefined) {
      if (!Array.isArray(node.nodes)) changes.push(`Reset the damaged list of children of "${id}"`);
      const children: string[] = [];
      for (const childId of Array.isArray(node.nodes) ? (node.nodes as unknown[]) : []) {
        if (!claim(id, childId)) continue;
        children.push(childId);
        adopt(id, childId);
      }
      node.nodes = children;
    }

    if (node.linkedNodes !== undefined) {
      const linked: Record<string, string> = {};
      for (const [slot, childId] of Object.entries(isObject(node.linkedNodes) ? node.linkedNodes : {})) {
        if (!claim(id, childId)) continue;
        linked[slot] = childId;
        adopt(id, childId);
      }
      node.linkedNodes = linked;
    }
  };

  visit(ROOT);

  for (const [id, node] of Object.entries(tree)) {
    if (kept.has(id)) continue;
    changes.push(`Removed "${id}" (${(isObject(node) && typeName(node)) || 'unknown'}), which is not connected to ROOT`);
    delete tree[id];
  }

  return { content: tree, changes };
}
