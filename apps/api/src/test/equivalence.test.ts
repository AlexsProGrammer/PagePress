// A stored page from before the shared blocks looks the same afterwards. The fixture was written by
// the string renderer that the blocks replaced (plan 27), and is compared as a DOM, not as text.
// The one intended difference, edited into the fixture: an emptied custom `href` (a refused script
// URL) is no longer written as `href=""`

import { readFileSync } from 'fs';
import { parseDocument } from 'htmlparser2';
import { expect, it } from 'vitest';
import { renderContentJSON, renderElementContent } from '../lib/renderer.js';
import { DEFAULT_THEME } from '@pagepress/types';

type Json = Record<string, unknown>;

const DEFAULTS: Record<string, Json> = JSON.parse(
  readFileSync(new URL('./fixtures/block-defaults.json', import.meta.url), 'utf8'),
);

const VARIANTS: Array<[string, Json]> = [
  ['Image', { src: '/uploads/a.png', width: 200, height: 100, alt: 'A "quoted" <alt>' }],
  ['Image', { src: '/uploads/b.png' }],
  ['Image', { alt: '' }],
  ['Button', { variant: 'outline', size: 'lg', iconBefore: 'ArrowRight', iconAfter: 'Share2' }],
  ['Button', { href: 'https://example.com', target: '_blank', fullWidth: true }],
  ['Button', { href: 'javascript:alert(1)', text: "Tom's <b>" }],
  ['Video', { source: 'mp4', url: 'http://localhost:3000/uploads/a.mp4', posterImage: '/uploads/p.png', autoplay: true, muted: true, loop: true }],
  ['Video', { source: 'vimeo', url: 'https://vimeo.com/123' }],
  ['Video', { url: 'nonsense' }],
  ['IconBox', { layout: 'left', headingTag: 'h4', heading: 'A & B', iconName: 'constructor' }],
  ['Icon', { iconName: 'Heart', size: '32px', strokeWidth: 1.5 }],
  ['List', { listType: 'ol', items: ['<i>one</i>', 'two'], htmlContent: '' }],
  ['List', { htmlContent: '<ul><li onclick="x()">One</li></ul><script>alert(1)</script>' }],
  ['Text', { htmlContent: '', text: 'Plain <text>' }],
  ['Text', { htmlContent: '<p style="text-align: center">Rich <strong>x</strong></p><img src=x onerror=alert(1)>' }],
  ['Heading', { level: 'h1', htmlContent: '<p style="text-align: center">One</p><p>Two</p>', color: '#ff0000' }],
  ['Heading', { linkUrl: '/a', linkTarget: '_blank', level: 3 }],
  ['HTMLBlock', { html: '<h3 onclick="a()">T</h3>', css: 'h3 { color: red }', javascript: 'window.a = "</script>";' }],
  ['Container', { htmlTag: 'article' }],
  ['Div', { htmlTag: 'script', className: 'wide', metadata: { elementId: 'hero', customAttributes: [
    { name: 'data-test', value: 'yes' }, { name: 'tabindex', value: '0' }, { name: 'hidden', value: '' }, { name: 'aria-label', value: 'x' }, { name: 'href', value: 'javascript:1' },
  ] } }],
  ['Spacer', { visibilityRules: { enabled: false }, metadata: { customCSS: '%root% { color: red }' } }],
];

const node = (type: string, props: Json, nodes: string[] = [], parent = 'ROOT'): Json =>
  ({ type: { resolvedName: type }, props, nodes, linkedNodes: {}, parent });

function page(): Json {
  const tree: Json = {};
  const ids: string[] = [];
  const add = (id: string, type: string, props: Json) => { tree[id] = node(type, props); ids.push(id); };
  // Blocks added after the shared blocks have no "before"
  // Plan 37's blocks had no string renderer either. e2e/blocks.spec.ts compares them
  // Plan 41's account and data blocks are new as well
  const later = ['LoginForm', 'RegisterForm', 'ForgotPasswordForm', 'ProfileForm', 'LogoutButton', 'DataTable', 'DataDetail', 'EntryForm', 'EntryActions', 'DataStat', 'DataChart', 'ConsentBanner', 'Grid', 'Accordion', 'AccordionItem', 'Tabs', 'TabItem', 'Modal', 'VideoPopup', 'Gallery', 'Slider', 'Tooltip', 'Alert', 'ProgressBar', 'Counter', 'Table', 'Map'];
  for (const type of Object.keys(DEFAULTS).filter((name) => !later.includes(name)).sort()) {
    add(`d-${type}`, type, DEFAULTS[type]!);
    add(`e-${type}`, type, {});
  }
  VARIANTS.forEach(([type, props], i) => add(`v${i}`, type, { ...DEFAULTS[type], ...props }));
  tree.parent = node('Section', {}, ['row']);
  tree.row = node('Row', {}, ['col'], 'parent');
  tree.col = node('Column', { width: '1fr' }, ['inner'], 'row');
  tree.inner = node('Heading', { text: 'Deep' }, [], 'col');
  tree.unknown = node('shop/thing', {}, ['kept']);
  tree.kept = node('Text', { text: 'kept' }, [], 'unknown');
  tree.glob = node('GlobalElement', { globalElementId: 'g1' });
  tree.ROOT = node('Container', { padding: 24, minHeight: 400 }, [...ids, 'parent', 'unknown', 'glob']);
  return tree;
}

const GLOBAL = { ROOT: node('Container', {}, ['gb']), gb: node('Button', { text: 'Global' }) };

interface Dom { type: string; name?: string; data?: string; attribs?: Record<string, string>; children?: Dom[] }

/** One line per node; attribute order and the spelling of empty attributes do not matter */
function normal(html: string): string {
  const lines: string[] = [];
  const visit = (element: Dom, depth: number, inSvg = false) => {
    // Whitespace between the paths of an icon draws nothing
    if (inSvg && element.type === 'text' && !element.data?.trim()) return;
    const pad = '  '.repeat(Math.max(depth, 0));
    if (element.type === 'text') lines.push(`${pad}${JSON.stringify(element.data)}`);
    else if (element.type === 'comment') lines.push(`${pad}<!--${element.data}-->`);
    else if (element.name) {
      const attrs = Object.entries(element.attribs ?? {})
        .map(([name, value]) => `${name.toLowerCase()}=${JSON.stringify(name === 'style' ? value.replace(/\s*([:;])\s*/g, '$1').replace(/;$/, '') : value)}`)
        .sort();
      lines.push(`${pad}<${[element.name, ...attrs].join(' ')}>`);
    }
    element.children?.forEach((child) => visit(child, depth + 1, inSvg || element.name === 'svg'));
  };
  visit(parseDocument(html) as unknown as Dom, -1);
  return lines.join('\n');
}

const globals = new Map([['g1', GLOBAL]]);

it('renders a stored page as before', async () => {
  const { html, css } = renderContentJSON(page(), '', DEFAULT_THEME, { globals });
  await expect(`${normal(html)}\n`).toMatchFileSnapshot('./fixtures/equivalence-public.html.txt');
  await expect(`${css}\n`).toMatchFileSnapshot('./fixtures/equivalence-public.css.txt');
});

it('renders the canvas elements as before', async () => {
  const { html, css } = await renderElementContent(page(), 'pp-preview', DEFAULT_THEME, { globals, canvas: true });
  await expect(`${normal(html)}\n`).toMatchFileSnapshot('./fixtures/equivalence-canvas.html.txt');
  await expect(`${css}\n`).toMatchFileSnapshot('./fixtures/equivalence-canvas.css.txt');
});
