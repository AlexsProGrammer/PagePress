// A short way to write the elements of the starter layouts

import { getBlock } from '@pagepress/blocks';
import { colorRef, generateNodeId, wrapInDocument, type ElementTree, type TreeNode } from '@pagepress/types';
import { starterImage } from './images.js';

type Props = Record<string, unknown>;

export interface Spec {
  type: string;
  props: Props;
  children: Spec[];
}

export const el = (type: string, props: Props = {}, children: Spec[] = []): Spec => ({ type, props, children });

export function toTree(spec: Spec): ElementTree {
  const nodes: Record<string, TreeNode> = {};
  const add = (item: Spec, parent: string | null): string => {
    const block = getBlock(item.type);
    if (!block) throw new Error(`Starter layout names an unknown block "${item.type}"`);
    const id = generateNodeId();
    const node: TreeNode = {
      type: { resolvedName: item.type },
      // A copy, without what is not written to JSON
      props: JSON.parse(JSON.stringify({ ...block.defaults, ...item.props })) as Props,
      parent,
      nodes: [],
      linkedNodes: {},
      isCanvas: block.accepts !== false,
      displayName: block.label,
      custom: {},
      hidden: false,
    };
    nodes[id] = node;
    node.nodes = item.children.map((child) => add(child, id));
    return id;
  };
  const rootId = add(spec, null);
  return { rootId, nodes };
}

/** A page made of sections, one below the other */
export function toDocument(sections: Spec[]): Record<string, TreeNode> {
  const trees = sections.map(toTree);
  const document = wrapInDocument(trees[0]!);
  for (const tree of trees.slice(1)) {
    Object.assign(document, tree.nodes);
    document[tree.rootId]!.parent = 'ROOT';
    document.ROOT!.nodes!.push(tree.rootId);
  }
  document.ROOT!.props = { ...getBlock('Container')!.defaults, gap: 0, padding: 0, minHeight: 400, metadata: undefined };
  return JSON.parse(JSON.stringify(document)) as Record<string, TreeNode>;
}

// ─── Pieces ────────────────────────────────────────────────────────────

/** A light tint of a theme colour */
export const tint = (color: string, percent: number) => `color-mix(in srgb, ${colorRef(color)} ${percent}%, transparent)`;

const paragraph = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const heading = (level: number, text: string, props: Props = {}) =>
  el('Heading', { level, text, htmlContent: paragraph(text), textAlign: 'left', ...props });

export const text = (content: string, props: Props = {}) =>
  el('Text', { text: content, htmlContent: `<p>${paragraph(content)}</p>`, ...props });

export const centered = (level: number, title: string, intro?: string) => [
  heading(level, title, { textAlign: 'center' }),
  ...(intro ? [text(intro, { textAlign: 'center' })] : []),
];

export const button = (label: string, href: string, props: Props = {}) => el('Button', { text: label, href, ...props });

export const picture = (name: string, alt: string, props: Props = {}) => el('Image', { src: starterImage(name), alt, ...props });

export const section = (children: Spec[], props: Props = {}) =>
  el('Section', { minHeight: '0px', padding: '64px', breakpointStyling: { mobile: { layout: { padding: { top: '40px', right: '20px', bottom: '40px', left: '20px' } } } }, ...props }, [
    el('Container', { padding: 0, gap: 20, minHeight: 0 }, children),
  ]);

export const shaded = (children: Spec[]) => section(children, { backgroundColor: tint('secondary', 10) });

export const grid = (columns: number, children: Spec[], props: Props = {}) =>
  el('Grid', { gridColumns: String(columns), gridColumnsTablet: String(Math.min(columns, 2)), gridColumnsMobile: '1', gap: 24, ...props }, children);

/** A box of a grid */
export const card = (children: Spec[], props: Props = {}) =>
  el('Container', { padding: 24, gap: 12, minHeight: 0, borderWidth: 1, borderRadius: 12, borderColor: tint('secondary', 35), ...props }, children);

export const row = (children: Spec[]) =>
  el('Container', { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, padding: 0, minHeight: 0, advancedStyling: { layout: { flex: { wrap: 'wrap' } } } }, children);
