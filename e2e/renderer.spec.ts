// The builder's preview and the public page must show every block the same

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
/** The API serves the public pages itself */
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

type Json = Record<string, unknown>;

const DEFAULTS: Record<string, Json> = JSON.parse(
  readFileSync(fileURLToPath(new URL('../apps/api/src/test/fixtures/block-defaults.json', import.meta.url)), 'utf8'),
);

/** A picture that needs no upload */
const PIXEL = '/uploads/missing.png';

/** Settings on top of the defaults, so that more than the plain look is compared */
const VARIANTS: Array<[string, string, Json]> = [
  ['picture', 'Image', { src: PIXEL, width: 200, height: 100 }],
  ['noimage', 'Image', {}],
  ['outline', 'Button', { variant: 'outline', size: 'lg', iconBefore: 'ArrowRight' }],
  ['wide', 'Button', { fullWidth: true, size: 'sm' }],
  ['anchor', 'Button', { href: '#top' }],
  ['mp4', 'Video', { source: 'mp4', url: '' }],
  ['boxleft', 'IconBox', { layout: 'left', headingTag: 'h4' }],
  ['numbers', 'List', { listType: 'ol', bulletStyle: 'decimal' }],
  ['code', 'HTMLBlock', { html: '<h3>Title</h3><ul><li>One</li></ul>' }],
  ['styled', 'Heading', {
    level: 1, textAlign: 'center', color: '#ff0000',
    htmlContent: '<p>Rich <strong>text</strong></p>',
    advancedStyling: { typography: { fontSize: '50px' } },
  }],
  ['custom', 'Div', {
    metadata: { elementId: 'my-hero', customAttributes: [{ id: 'a', name: 'data-test', value: 'yes' }] },
  }],
];

const node = (type: string, props: Json, parent: string | null, nodes: string[] = []): Json => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {},
  isCanvas: ['Container', 'Section', 'Row', 'Column', 'Div'].includes(type), displayName: type, custom: {}, hidden: false,
});

/** A page with every block */
function allBlocks() {
  const tree: Record<string, Json> = {};
  const add = (id: string, type: string, props: Json, parent: string, nodes: string[] = []) => {
    tree[id] = node(type, { ...DEFAULTS[type], ...props }, parent, nodes);
    return id;
  };
  const top = [
    ...Object.keys(DEFAULTS)
      .filter((type) => !['Container', 'Section', 'Row', 'Column'].includes(type))
      // It floats over the public page, and its own script opens it there
      .filter((type) => type !== 'ConsentBanner')
      // e2e/blocks.spec.ts covers these
      .filter((type) => !['Grid', 'Accordion', 'AccordionItem', 'Tabs', 'TabItem', 'Modal', 'VideoPopup', 'Gallery', 'Slider', 'Tooltip', 'Alert', 'ProgressBar', 'Counter', 'Table', 'Map'].includes(type))
      // On the canvas their content is shown to be edited, or with examples. e2e/menus.spec.ts covers them
      .filter((type) => !['Offcanvas', 'Breadcrumbs', 'NavMenu'].includes(type))
      // The page adds the trap and the signed time to a form, and shows nothing of a hidden field. e2e/forms.spec.ts covers them
      .filter((type) => !['Form', 'FormHidden'].includes(type))
      // What these show depends on who is logged in. e2e/members.spec.ts covers them
      .filter((type) => !['LoginForm', 'RegisterForm', 'ForgotPasswordForm', 'ProfileForm', 'LogoutButton', 'DataTable', 'DataDetail', 'EntryForm', 'EntryActions', 'DataStat', 'DataChart'].includes(type))
      .map((type) => add(type.toLowerCase(), type, {}, 'ROOT')),
    ...VARIANTS.map(([id, type, props]) => add(id, type, props, 'ROOT')),
    add('section', 'Section', {}, 'ROOT', ['row']),
    add('box', 'Container', { flexDirection: 'row', alignItems: 'center' }, 'ROOT', ['inbox-link', 'inbox-button']),
  ];
  add('row', 'Row', {}, 'section', ['col1', 'col2']);
  add('col1', 'Column', { width: '33%' }, 'row', ['coltext']);
  add('col2', 'Column', {}, 'row');
  add('coltext', 'Text', {}, 'col1');
  add('inbox-link', 'Link', {}, 'box');
  add('inbox-button', 'Button', {}, 'box');
  tree.ROOT = node('Container', { padding: 24, minHeight: 400, backgroundColor: '#ffffff' }, null, top);
  return tree;
}

const PROPERTIES = [
  'display', 'position', 'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'line-height',
  'text-align', 'text-decoration-line', 'letter-spacing', 'list-style-type',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border-top-width', 'border-top-style', 'border-top-color', 'border-radius',
  'flex-direction', 'justify-content', 'align-items', 'gap', 'object-fit',
];

/** Styles, position and size of every element and its parts, keyed by where it is */
async function measure(page: Page, ids: string[]) {
  return page.evaluate(({ ids, properties }) => {
    const origin = document.getElementById('pp-ROOT')!.getBoundingClientRect();
    const result: Record<string, { styles: Record<string, string>; box: number[] }> = {};
    const add = (key: string, element: Element) => {
      const computed = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      result[key] = {
        styles: Object.fromEntries(properties.map((p) => [p, computed.getPropertyValue(p)])),
        box: [rect.x - origin.x, rect.y - origin.y, rect.width, rect.height],
      };
    };
    const walk = (key: string, element: Element) => {
      add(key, element);
      // What is inside an icon or a video is not ours to compare
      if (['svg', 'iframe', 'video'].includes(element.tagName.toLowerCase())) return;
      [...element.children]
        .filter((child) => !['STYLE', 'SCRIPT'].includes(child.tagName) && !child.id.startsWith('pp-') && child.id !== 'my-hero')
        .forEach((child, index) => walk(`${key} > ${child.tagName.toLowerCase()}[${index}]`, child));
    };
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) walk(id, element);
      else result[id] = { styles: { missing: 'true' }, box: [] };
    }
    return result;
  }, { ids, properties: PROPERTIES });
}

async function signIn(page: Page) {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  expect((await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } })).ok()).toBe(true);
}

/** Everything a theme can change, away from the defaults */
const CHANGED_THEME = {
  colors: [
    { id: 'primary', name: 'Primary', value: '#b91c1c', category: 'primary' },
    { id: 'foreground', name: 'Foreground', value: '#14532d', category: 'neutral' },
    { id: 'background', name: 'Background', value: '#fefce8', category: 'neutral' },
  ],
  typography: {
    fontFamily: { heading: 'Georgia', body: 'Arial' }, baseFontSize: 18, bodyLineHeight: 1.8,
    headingSizes: Object.fromEntries([1, 2, 3, 4, 5, 6].map((level) => [`h${level}`, { desktop: `${50 - level * 4}px` }])),
  },
  elements: {
    button: { padding: '4px 30px', borderRadius: '0px', fontSize: '15px' },
    link: { color: 'var(--pp-color-primary)', textDecoration: 'underline' },
    container: { maxWidth: '700px', padding: '8px 20px' },
  },
};

async function setTheme(page: Page, theme: Json) {
  const response = await page.request.put(`${API}/theme`, { data: theme });
  expect(response.ok(), await response.text()).toBe(true);
}

async function createPage(page: Page, contentJson: Json) {
  const slug = `blocks-${Date.now()}`;
  const created = await page.request.post(`${API}/pages`, { data: { title: slug, slug, contentJson, published: true } });
  expect(created.status(), await created.text()).toBe(201);
  const id: string = (await created.json()).data.page.id;
  return { id, slug };
}

async function compare(page: Page) {
  const tree = allBlocks();
  const ids = Object.keys(tree).map((id) => (id === 'custom' ? 'my-hero' : `pp-${id}`));
  const { id, slug } = await createPage(page, tree);

  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect(page.locator('#my-hero')).toBeVisible();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  // The preview shows the public rendering in a frame. Here the canvas itself is compared with it,
  // so it is shown again in its preview state
  await expect(page.locator('iframe[title="Preview"]')).toBeVisible();
  await page.addStyleTag({ content: 'div.hidden:has([data-builder-canvas]) { display: block !important; } div:has(> iframe[title="Preview"]) { display: none !important; }' });
  await expect(page.locator('#my-hero[data-test="yes"]')).toBeVisible();
  // Let the editor's transitions end
  await page.waitForTimeout(1000);
  const width = await page.locator('[data-builder-canvas]').evaluate((el) => el.clientWidth);
  const builder = await measure(page, ids);

  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${SITE}/${slug}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#my-hero[data-test="yes"]')).toBeVisible();
  const site = await measure(page, ids);

  const differences: string[] = [];
  for (const key of new Set([...Object.keys(builder), ...Object.keys(site)])) {
    const a = builder[key];
    const b = site[key];
    if (!a || !b) {
      differences.push(`${key}: only ${a ? 'in the builder' : 'on the page'}`);
      continue;
    }
    for (const [property, value] of Object.entries(a.styles)) {
      if (b.styles[property] !== value) differences.push(`${key} ${property}: builder "${value}", page "${b.styles[property]}"`);
    }
    if (a.box.some((number, i) => Math.abs(number - b.box[i]!) > 1)) {
      differences.push(`${key} box [x,y,w,h]: builder ${a.box.map(Math.round)}, page ${b.box.map(Math.round)}`);
    }
  }
  expect(differences).toEqual([]);
}

test('every block looks the same in the builder preview and on the public page', async ({ page }) => {
  await signIn(page);
  await compare(page);
});

test('every block still looks the same with a changed theme', async ({ page }) => {
  await signIn(page);
  const { data } = await (await page.request.get(`${API}/theme`)).json();
  const { colors, typography, elements } = data.settings;
  await setTheme(page, CHANGED_THEME);
  try {
    await compare(page);
  } finally {
    await setTheme(page, { colors, typography, elements });
  }
});

test('a linked button follows the primary colour without saving the page', async ({ page }) => {
  await signIn(page);
  const { data } = await (await page.request.get(`${API}/theme`)).json();
  const colors: Array<{ id: string; value: string }> = data.settings.colors;
  const tree = {
    ROOT: node('Container', {}, null, ['linked', 'own']),
    linked: node('Button', { ...DEFAULTS.Button, backgroundColor: 'var(--pp-color-primary)' }, 'ROOT'),
    own: node('Button', { ...DEFAULTS.Button, backgroundColor: '#ff0000' }, 'ROOT'),
  };
  const { id, slug } = await createPage(page, tree);
  const colorOf = (element: string) => page.locator(element).evaluate((el) => getComputedStyle(el).backgroundColor);

  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect.poll(() => colorOf('#pp-linked')).toBe('rgb(59, 130, 246)');

  try {
    await setTheme(page, { colors: colors.map((c) => (c.id === 'primary' ? { ...c, value: '#008000' } : c)) });
    await page.reload();
    await expect.poll(() => colorOf('#pp-linked')).toBe('rgb(0, 128, 0)');
    expect(await colorOf('#pp-own')).toBe('rgb(255, 0, 0)');

    await page.goto(`${SITE}/${slug}`, { waitUntil: 'domcontentloaded' });
    expect(await colorOf('#pp-linked')).toBe('rgb(0, 128, 0)');
    expect(await colorOf('#pp-own')).toBe('rgb(255, 0, 0)');
  } finally {
    await setTheme(page, { colors });
  }
});
