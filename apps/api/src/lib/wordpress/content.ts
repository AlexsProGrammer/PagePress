// Content of WordPress as elements of the builder: headings and images become their blocks, everything
// else text. Bricks and Elementor pages keep only their headings, texts and pictures. No code is taken

import { DomUtils, parseDocument } from 'htmlparser2';
import { sanitizeRichText } from '../content-safety.js';
import { el, heading, toDocument, type Spec } from '../starters/build.js';
import { unserialize } from './php.js';

type Node = ReturnType<typeof parseDocument>['children'][number];
type Element = ReturnType<typeof DomUtils.findAll>[number];
/** Also script and style elements, which have types of their own */
const isTag = (node: Node): node is Element => 'attribs' in node;

export type Piece =
  | { kind: 'heading'; level: number; html: string }
  | { kind: 'text'; html: string }
  | { kind: 'image'; src: string; alt: string };

const BLOCK_START = /^<(p|h[1-6]|ul|ol|li|div|table|blockquote|pre|figure|section|article|img|!--)/i;
const WRAPPERS = new Set(['div', 'section', 'article', 'main', 'header', 'footer', 'span', 'center']);
const DROPPED = new Set(['script', 'style', 'noscript', 'form']);

/** The classic editor stores paragraphs as empty lines */
function paragraphs(html: string): string {
  if (html.includes('<!-- wp:')) return html;
  return html.split(/\r?\n\s*\r?\n/).map((part) => part.trim()).filter(Boolean)
    .map((part) => (BLOCK_START.test(part) ? part : `<p>${part.replace(/\r?\n/g, '<br>')}</p>`)).join('\n');
}

export function htmlPieces(html: string): Piece[] {
  const pieces: Piece[] = [];
  let open = '';
  const flush = () => {
    const clean = sanitizeRichText(open).trim();
    if (clean) pieces.push({ kind: 'text', html: clean });
    open = '';
  };
  const images = (node: Node) => (isTag(node) ? DomUtils.findAll((one) => one.name === 'img', [node]) : []);
  const walk = (nodes: Node[], depth: number) => {
    for (const node of nodes) {
      if (!isTag(node)) {
        if (node.type === 'text' && node.data.trim()) open += DomUtils.getOuterHTML(node);
        continue;
      }
      if (DROPPED.has(node.name)) continue;
      const found = images(node);
      if (/^h[1-6]$/.test(node.name)) {
        flush();
        const inner = sanitizeRichText(DomUtils.getInnerHTML(node)).trim();
        if (inner) pieces.push({ kind: 'heading', level: Number(node.name[1]), html: inner });
      } else if (node.name === 'img' || (['figure', 'p', 'a'].includes(node.name) && found.length > 0 && !DomUtils.textContent(node).trim())) {
        flush();
        for (const image of node.name === 'img' ? [node] : found) pieces.push({ kind: 'image', src: image.attribs.src ?? '', alt: image.attribs.alt ?? '' });
      } else if (depth < 20 && (WRAPPERS.has(node.name) || (node.name === 'figure' && found.length > 0))) {
        walk(node.children, depth + 1);
      } else if (node.name === 'iframe') {
        const src = node.attribs.src ?? '';
        if (/^https?:\/\//.test(src)) open += `<p><a href="${src.replace(/"/g, '&quot;')}">${src.replace(/</g, '&lt;')}</a></p>`;
      } else {
        open += DomUtils.getOuterHTML(node);
      }
    }
  };
  walk(parseDocument(paragraphs(html)).children, 0);
  flush();
  return pieces;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const string = (value: unknown) => (typeof value === 'string' ? value : '');
const headingPiece = (title: string, tag: string): Piece[] => {
  const html = sanitizeRichText(title).trim();
  return html ? [{ kind: 'heading', level: Number(/^h([1-6])$/.exec(tag)?.[1] ?? 2), html }] : [];
};
const imagePiece = (image: unknown): Piece[] => (string(record(image).url) ? [{ kind: 'image', src: string(record(image).url), alt: '' }] : []);

function elementorPieces(json: string): Piece[] {
  const walk = (list: unknown, depth: number): Piece[] => (Array.isArray(list) && depth < 30 ? list.flatMap((item) => {
    const one = record(item);
    const settings = record(one.settings);
    const own = one.widgetType === 'heading' ? headingPiece(string(settings.title), string(settings.header_size) || 'h2')
      : one.widgetType === 'text-editor' ? htmlPieces(string(settings.editor))
        : one.widgetType === 'image' ? imagePiece(settings.image) : [];
    return [...own, ...walk(one.elements, depth + 1)];
  }) : []);
  return walk(JSON.parse(json), 0);
}

function bricksPieces(serialized: string): Piece[] {
  const list = unserialize(serialized);
  return (Array.isArray(list) ? list : []).flatMap((item) => {
    const one = record(item);
    const settings = record(one.settings);
    if (one.name === 'heading') return headingPiece(string(settings.text), string(settings.tag) || 'h2');
    if (one.name === 'text' || one.name === 'text-basic') return htmlPieces(string(settings.text));
    return one.name === 'image' ? imagePiece(settings.image) : [];
  });
}

/** What a page or post holds. A page builder's data wins over the content, which is often empty or stale */
export function piecesOf(content: string, meta: ReadonlyMap<string, string>): Piece[] {
  const elementor = meta.get('_elementor_data');
  const bricks = meta.get('_bricks_page_content_2');
  try {
    const built = elementor ? elementorPieces(elementor) : bricks ? bricksPieces(bricks) : [];
    if (built.length > 0) return built;
  } catch {
    // Data that cannot be read: the content of the page is what is left
  }
  return htmlPieces(content);
}

export function pieceDocument(pieces: Piece[]): Record<string, unknown> {
  const specs: Spec[] = pieces.map((piece) => {
    if (piece.kind === 'image') return el('Image', { src: piece.src, alt: piece.alt });
    const plain = DomUtils.textContent(parseDocument(piece.html));
    if (piece.kind === 'heading') return heading(piece.level, plain, { htmlContent: piece.html });
    return el('Text', { text: plain, htmlContent: piece.html });
  });
  return toDocument([el('Container', { padding: 24, gap: 16, minHeight: 0 }, specs)]);
}
