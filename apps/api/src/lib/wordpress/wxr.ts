// Reading a WordPress export file (WXR). htmlparser2 knows no own entities, so a file cannot blow up

import { DomUtils, parseDocument } from 'htmlparser2';
import { badRequest } from '../errors.js';

type Element = ReturnType<typeof DomUtils.findAll>[number];

export interface WxrTerm { kind: 'category' | 'tag'; slug: string; name: string; parent: string }
export interface WxrItem {
  id: string;
  type: string;
  status: string;
  title: string;
  slug: string;
  link: string;
  date: string;
  content: string;
  password: string;
  parent: string;
  order: number;
  attachmentUrl: string;
  author: string;
  terms: Array<{ domain: string; slug: string; name: string }>;
  meta: Map<string, string>;
}
export interface Wxr {
  siteUrl: string;
  terms: WxrTerm[];
  menus: Map<string, string>;
  authors: Map<string, string>;
  items: WxrItem[];
}

const children = (node: Element, name: string) => node.children.filter((child): child is Element => 'attribs' in child && child.name === name);
const text = (node: Element | undefined, name: string) => {
  const found = node && children(node, name)[0];
  return found ? DomUtils.textContent(found) : '';
};

export function parseWxr(xml: string): Wxr {
  const document = parseDocument(xml, { xmlMode: true });
  const channel = DomUtils.findOne((node) => node.name === 'channel', document.children, true);
  if (!channel || !text(channel, 'wp:wxr_version')) throw badRequest('This is not a WordPress export file');

  const terms: WxrTerm[] = [
    ...children(channel, 'wp:category').map((node) => ({ kind: 'category' as const, slug: text(node, 'wp:category_nicename'), name: text(node, 'wp:cat_name'), parent: text(node, 'wp:category_parent') })),
    ...children(channel, 'wp:tag').map((node) => ({ kind: 'tag' as const, slug: text(node, 'wp:tag_slug'), name: text(node, 'wp:tag_name'), parent: '' })),
  ].filter((term) => term.slug && term.name);
  const menus = new Map(children(channel, 'wp:term')
    .filter((node) => text(node, 'wp:term_taxonomy') === 'nav_menu')
    .map((node) => [text(node, 'wp:term_slug'), text(node, 'wp:term_name')]));
  const authors = new Map(children(channel, 'wp:author').map((node) => [text(node, 'wp:author_login'), text(node, 'wp:author_email')]));

  const items = children(channel, 'item').map((node): WxrItem => ({
    id: text(node, 'wp:post_id'),
    type: text(node, 'wp:post_type'),
    status: text(node, 'wp:status'),
    title: text(node, 'title'),
    slug: text(node, 'wp:post_name'),
    link: text(node, 'link'),
    date: text(node, 'wp:post_date_gmt'),
    content: text(node, 'content:encoded'),
    password: text(node, 'wp:post_password'),
    parent: text(node, 'wp:post_parent'),
    order: Number(text(node, 'wp:menu_order')) || 0,
    attachmentUrl: text(node, 'wp:attachment_url'),
    author: text(node, 'dc:creator'),
    terms: children(node, 'category').map((term) => ({ domain: term.attribs.domain ?? '', slug: term.attribs.nicename ?? '', name: DomUtils.textContent(term) })),
    meta: new Map(children(node, 'wp:postmeta').map((meta) => [text(meta, 'wp:meta_key'), text(meta, 'wp:meta_value')])),
  })).filter((item) => item.id);

  return { siteUrl: text(channel, 'wp:base_site_url') || text(channel, 'link'), terms, menus, authors, items };
}
