// PagePress v0.0.24 - 2026-12-30
// The element clipboard. It lives in localStorage so it works across pages and tabs.

import { z } from 'zod';
import type { SerializedNodes } from '@craftjs/core';
import type { SerializedTree } from './nodeTree';

export const CLIPBOARD_KEY = 'pagepress.clipboard';
const CHANGED = 'pagepress:clipboard';
const SYSTEM_STALE_KEY = 'pagepress.clipboard.stale';

const nodeSchema = z.looseObject({
  type: z.union([z.string(), z.looseObject({ resolvedName: z.string() })]),
  isCanvas: z.boolean(),
  props: z.record(z.string(), z.unknown()),
  displayName: z.string(),
  custom: z.record(z.string(), z.unknown()).optional(),
  hidden: z.boolean().optional(),
  parent: z.string().nullish(),
  nodes: z.array(z.string()).optional(),
  linkedNodes: z.record(z.string(), z.string()).optional(),
});

const clipboardSchema = z
  .object({
    type: z.literal('pagepress/nodes'),
    version: z.literal(1),
    rootId: z.string(),
    nodes: z.record(z.string(), nodeSchema),
  })
  // Every element must be reached from the root exactly once
  .refine(({ rootId, nodes }) => {
    const seen = new Set<string>();
    const open = [rootId];
    while (open.length > 0) {
      const id = open.pop()!;
      const node = Object.hasOwn(nodes, id) ? nodes[id] : undefined;
      if (!node || seen.has(id)) return false;
      seen.add(id);
      const children = [...(node.nodes ?? []), ...Object.values(node.linkedNodes ?? {})];
      if (children.some((child) => nodes[child]?.parent !== id)) return false;
      open.push(...children);
    }
    return seen.size === Object.keys(nodes).length;
  });

/** Throws if the browser cannot store it, for example when the storage is full */
export function writeClipboard(tree: SerializedTree): void {
  const raw = JSON.stringify({ type: 'pagepress/nodes', version: 1, ...tree });
  localStorage.setItem(CLIPBOARD_KEY, raw);
  window.dispatchEvent(new Event(CHANGED));
  // As text on the system clipboard, so that it can be pasted on another PagePress site
  localStorage.setItem(SYSTEM_STALE_KEY, 'true');
  void navigator.clipboard?.writeText(raw).then(() => localStorage.removeItem(SYSTEM_STALE_KEY), () => undefined);
}

/** Whether the system clipboard does not have the last copied element, so that its text is older */
export function isSystemClipboardStale(): boolean {
  return localStorage.getItem(SYSTEM_STALE_KEY) !== null;
}

export function parseClipboard(raw: string): SerializedTree {
  const { rootId, nodes } = clipboardSchema.parse(JSON.parse(raw));
  return { rootId, nodes: nodes as unknown as SerializedNodes };
}

export function hasClipboard(): boolean {
  return localStorage.getItem(CLIPBOARD_KEY) !== null;
}

/** Null if the clipboard is empty, throws if its content cannot be used */
export function readClipboard(): SerializedTree | null {
  const raw = localStorage.getItem(CLIPBOARD_KEY);
  return raw === null ? null : parseClipboard(raw);
}

export function subscribeClipboard(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
}
