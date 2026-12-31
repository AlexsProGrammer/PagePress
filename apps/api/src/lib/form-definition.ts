// The published form that a message is sent to. Which fields there are, what they must hold and what
// happens with the message comes from here, never from the browser

import { and, eq, isNull } from 'drizzle-orm';
import {
  DEVICES, FORM_BLOCK, formFields, hiddenDevicesWithSetting, mergeElementMetadata,
  type FormField, type VisibilityContext, type VisibilityRules,
} from '@pagepress/types';
import { db } from './db.js';
import { entries, globalElements, pages } from './schema.js';
import { loadGlobalElements } from './global-elements.js';

type Props = Record<string, unknown>;
interface Node {
  type?: { resolvedName?: string } | string;
  props?: Props;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  hidden?: boolean;
}
export type Tree = Record<string, Node | undefined>;

export interface FormDefinition {
  /** `<document>.<node>` */
  key: string;
  documentKey: string;
  nodeId: string;
  name: string;
  props: Props;
  /** The fields this visitor can see */
  fields: FormField[];
  content: Tree;
  globals: Map<string, Record<string, unknown>>;
  /** Who wrote the page, entry or element. Entries made by the form belong to them */
  authorId: string | null;
}

export const FORM_KEY = /^([peg])\.([\w-]{1,100})\.([\w-]{1,100})$/;

async function published(kind: string, id: string): Promise<{ content: unknown; authorId: string | null } | null> {
  if (kind === 'p') {
    const [row] = await db.select({ content: pages.contentJson, authorId: pages.authorId }).from(pages)
      .where(and(eq(pages.id, id), eq(pages.published, true), isNull(pages.deletedAt)));
    return row ?? null;
  }
  if (kind === 'e') {
    const [row] = await db.select({ content: entries.contentJson, authorId: entries.authorId }).from(entries)
      .where(and(eq(entries.id, id), eq(entries.published, true), isNull(entries.deletedAt)));
    return row ?? null;
  }
  const [row] = await db.select({ content: globalElements.contentJson, authorId: globalElements.createdBy })
    .from(globalElements).where(eq(globalElements.id, id));
  return row ?? null;
}

function hiddenFrom(props: Props, visibility: VisibilityContext): boolean {
  const merged = mergeElementMetadata(props);
  const hiddenOn = (merged.metadata as { hiddenOn?: unknown } | undefined)?.hiddenOn;
  return hiddenDevicesWithSetting(merged.visibilityRules as VisibilityRules | undefined, visibility, hiddenOn).length === DEVICES.length;
}

/** The props of the node and of everything it is in, or null when the tree does not reach it */
function pathTo(tree: Tree, target: string): Props[] | null {
  const seen = new Set<string>();
  const visit = (id: string): Props[] | null => {
    const node = tree[id];
    if (!node || node.hidden || seen.has(id)) return null;
    seen.add(id);
    if (id === target) return [node.props ?? {}];
    for (const child of [...(node.nodes ?? []), ...Object.values(node.linkedNodes ?? {})]) {
      const found = visit(child);
      if (found) return [node.props ?? {}, ...found];
    }
    return null;
  };
  return visit('ROOT');
}

export async function loadForm(key: string, visibility: VisibilityContext): Promise<FormDefinition | null> {
  const match = FORM_KEY.exec(key);
  if (!match) return null;
  const [, kind, id, nodeId] = match as unknown as [string, string, string, string];
  const document = await published(kind, id);
  const content = document?.content as Tree | null | undefined;
  const node = content?.[nodeId];
  const type = typeof node?.type === 'string' ? node.type : node?.type?.resolvedName;
  if (!content || !node || type !== FORM_BLOCK) return null;
  const path = pathTo(content, nodeId);
  if (!path || path.some((props) => hiddenFrom(props, visibility))) return null;

  const globals = await loadGlobalElements([content]);
  const props = node.props ?? {};
  return {
    key,
    documentKey: `${kind}.${id}`,
    nodeId,
    name: typeof props.formName === 'string' && props.formName.trim() ? props.formName.trim().slice(0, 100) : 'Form',
    props,
    fields: formFields(content, nodeId, globals).filter((field) => !field.chain.slice(1).some((p) => hiddenFrom(p, visibility))),
    content,
    globals,
    authorId: document!.authorId,
  };
}
