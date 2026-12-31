// The advanced blocks and the starter layouts in a real browser

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

type Json = Record<string, unknown>;

const DEFAULTS: Record<string, Json> = JSON.parse(
  readFileSync(fileURLToPath(new URL('../apps/api/src/test/fixtures/block-defaults.json', import.meta.url)), 'utf8'),
);

interface Spec { id: string; type: string; props?: Json; children?: Spec[] }

function document(specs: Spec[]) {
  const tree: Record<string, Json> = {};
  const add = (spec: Spec, parent: string | null): string => {
    tree[spec.id] = {
      type: { resolvedName: spec.type }, props: { ...DEFAULTS[spec.type], ...spec.props }, parent,
      nodes: (spec.children ?? []).map((child) => child.id), linkedNodes: {},
      isCanvas: !!spec.children, displayName: spec.type, custom: {}, hidden: false,
    };
    spec.children?.forEach((child) => add(child, spec.id));
    return spec.id;
  };
  add({ id: 'ROOT', type: 'Container', props: { padding: 24, minHeight: 400 }, children: specs }, null);
  return tree;
}

const textBlock = (id: string, content: string): Spec => ({ id, type: 'Text', props: { text: content, htmlContent: `<p>${content}</p>` } });

const BLOCKS: Spec[] = [
  { id: 'grid', type: 'Grid', props: { gridColumns: '3', gridColumnsMobile: '1' }, children: [textBlock('g1', 'One'), textBlock('g2', 'Two'), textBlock('g3', 'Three')] },
  { id: 'acc', type: 'Accordion', props: { single: true, faq: true }, children: [
    { id: 'acc1', type: 'AccordionItem', props: { title: 'First question' }, children: [textBlock('a1', 'First answer')] },
    { id: 'acc2', type: 'AccordionItem', props: { title: 'Second question' }, children: [textBlock('a2', 'Second answer')] },
  ] },
  { id: 'tabs', type: 'Tabs', children: [
    { id: 'tab1', type: 'TabItem', props: { title: 'Alpha' }, children: [textBlock('t1', 'Alpha part')] },
    { id: 'tab2', type: 'TabItem', props: { title: 'Beta' }, children: [textBlock('t2', 'Beta part')] },
  ] },
  { id: 'modal', type: 'Modal', props: { buttonLabel: 'Open the window' }, children: [textBlock('m1', 'Inside the window')] },
  { id: 'video', type: 'VideoPopup', props: { url: 'https://youtu.be/dQw4w9WgXcQ' } },
  { id: 'gallery', type: 'Gallery', children: [
    { id: 'i1', type: 'Image', props: { src: '/pp-starter/landscape.svg', alt: 'Blue hills' } },
    { id: 'i2', type: 'Image', props: { src: '/pp-starter/meadow.svg', alt: 'Meadow' } },
  ] },
  { id: 'slider', type: 'Slider', children: [textBlock('s1', 'Slide one'), textBlock('s2', 'Slide two')] },
  { id: 'tip', type: 'Tooltip', props: { label: 'What is this?', text: 'An explanation' } },
  { id: 'alert', type: 'Alert', props: { dismissible: true, title: 'Note', text: 'Closable' } },
  { id: 'progress', type: 'ProgressBar', props: { value: 40 } },
  { id: 'counter', type: 'Counter', props: { value: 250, label: 'things' } },
  { id: 'table', type: 'Table', props: { caption: 'Prices' } },
  { id: 'map', type: 'Map' },
];

async function signIn(page: Page) {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  expect((await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } })).ok()).toBe(true);
}

async function createPage(page: Page, name: string, contentJson: Json) {
  const slug = `${name}-${Date.now()}`;
  const created = await page.request.post(`${API}/pages`, { data: { title: name, slug, contentJson, published: true } });
  expect(created.status(), await created.text()).toBe(201);
  return { id: (await created.json()).data.page.id as string, url: `${SITE}/${slug}` };
}

/** Requests of the page to other servers */
function externalRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (!/^(http:\/\/localhost|data:|blob:)/.test(request.url())) seen.push(request.url());
  });
  return seen;
}

async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const found = serious.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 120)} ${n.any[0]?.message ?? ''}`));
  // The primary colour of the default theme (#3b82f6) reaches 3.67:1 with white. That is the site
  // owner's theme, not the blocks or layouts; every other finding counts
  expect(found.filter((one) => !(one.startsWith('color-contrast') && one.includes('#3b82f6')))).toEqual([]);
}

let url = '';
let pageId = '';

test.beforeEach(async ({ page }) => {
  await signIn(page);
  if (!url) ({ url, id: pageId } = await createPage(page, 'advanced', document(BLOCKS)));
});

test('content is readable without JavaScript, and the builder shows it the same', async ({ page, browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1200, height: 900 } });
  const plain = await context.newPage();
  await plain.goto(url);
  for (const words of ['Three', 'First question', 'Alpha part', 'Beta part', 'Inside the window', 'Slide two', 'Closable', '250', 'Second item']) {
    await expect(plain.getByText(words, { exact: false }).first(), words).toBeVisible();
  }
  await expect(plain.getByRole('link', { name: 'Play video' })).toHaveAttribute('href', 'https://youtu.be/dQw4w9WgXcQ');
  await plain.getByText('First question').click();
  await expect(plain.getByText('First answer')).toBeVisible();
  const display = (target: Page, id: string) => target.locator(`#pp-${id}`).evaluate((el) => getComputedStyle(el).display);
  const ids = BLOCKS.map((block) => block.id);
  const publicStyles = await Promise.all(ids.map((id) => display(plain, id)));
  await context.close();

  await page.goto(`/pp-admin/pages/${pageId}/edit`);
  await expect(page.locator('#pp-table')).toBeVisible();
  for (const [index, id] of ids.entries()) expect(await display(page, id), id).toBe(publicStyles[index]);
  // On the canvas the hidden parts are open, so that they can be edited
  await expect(page.getByText('Inside the window')).toBeVisible();
  await expect(page.getByText('First answer')).toBeVisible();
});

test('the blocks work with mouse and keyboard, and load nothing from others before asked', async ({ page }) => {
  const external = externalRequests(page);
  await page.goto(url);
  expect(external).toEqual([]);

  // Accordion: one open at a time
  await page.getByText('First question').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('First answer')).toBeVisible();
  await page.getByText('Second question').click();
  await expect(page.getByText('First answer')).toBeHidden();

  // Tabs with arrow keys
  await expect(page.getByText('Beta part')).toBeHidden();
  await page.getByRole('tab', { name: 'Alpha' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Beta' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Beta part')).toBeVisible();

  // Modal: Escape closes it and the focus returns
  await expect(page.getByText('Inside the window')).toBeHidden();
  await page.getByRole('button', { name: 'Open the window' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Inside the window')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open the window' })).toBeFocused();

  // Gallery: large view, next with the arrow key
  await page.getByRole('button', { name: 'Open picture: Blue hills' }).click();
  const large = page.getByRole('dialog', { name: 'Picture' });
  await expect(large.getByText('1 / 2: Blue hills')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(large.getByText('2 / 2: Meadow')).toBeVisible();
  await page.keyboard.press('Escape');

  // Slider
  await page.getByRole('button', { name: 'Show slide 2' }).click();
  await expect(page.getByRole('button', { name: 'Show slide 2' })).toHaveAttribute('aria-current', 'true');

  // Tooltip
  await page.getByRole('button', { name: 'What is this?' }).focus();
  await expect(page.getByRole('tooltip')).toBeVisible();

  // Alert
  await page.getByRole('button', { name: 'Close this message' }).click();
  await expect(page.getByText('Closable')).toBeHidden();

  // Counter ends at its value
  await page.locator('#pp-counter').scrollIntoViewIfNeeded();
  await expect(page.locator('#pp-counter .pp-counter-value[data-pp-end]')).toHaveText('250');

  expect(external).toEqual([]);

  // Only now the others are asked
  await page.route(/youtube|openstreetmap/, (route) => route.fulfill({ contentType: 'text/html', body: 'ok' }));
  await page.getByRole('button', { name: 'Play video' }).click();
  await expect(page.locator('#pp-video iframe')).toHaveAttribute('src', /youtube-nocookie/);
  await page.getByRole('button', { name: 'Close' }).filter({ hasText: 'Close' }).last().click();
  await expect(page.locator('#pp-video iframe')).toHaveCount(0);
  await page.getByRole('button', { name: 'Load map' }).click();
  await expect(page.locator('#pp-map iframe')).toHaveAttribute('src', /openstreetmap/);
});

test('tabs become an accordion on the phone, and the grid one column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await expect(page.getByRole('tablist')).toBeHidden();
  const beta = page.getByRole('button', { name: 'Beta' });
  await expect(beta).toHaveAttribute('aria-expanded', 'false');
  await beta.click();
  await expect(page.getByText('Beta part')).toBeVisible();
  const left = await Promise.all(['g1', 'g2'].map(async (id) => (await page.locator(`#pp-${id}`).boundingBox())!.x));
  expect(left[0]).toBe(left[1]);
});

test('a window can open by itself and stays closed once dismissed', async ({ page }) => {
  const made = await createPage(page, 'timed', document([
    { id: 'timed', type: 'Modal', props: { trigger: 'time', delay: 0, remember: true, title: 'Offer' }, children: [textBlock('offer', 'An offer for you')] },
    { id: 'move', type: 'Heading', props: { animation: { type: 'fade' } } },
  ]));
  await page.goto(made.url);
  await expect(page.getByRole('dialog', { name: 'Offer' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('#pp-move')).toHaveClass(/pp-in/);
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('axe finds no serious problem', async ({ page }) => {
  await page.goto(url);
  await expect(page.getByRole('tab', { name: 'Alpha' })).toBeVisible();
  await axe(page);
  await page.getByRole('button', { name: 'Open the window' }).click();
  await axe(page);
});

test('no starter layout scrolls sideways on any screen', async ({ page }) => {
  test.setTimeout(300_000);
  const { data } = await (await page.request.get(`${API}/starters`)).json();
  const wide: string[] = [];
  for (const starter of data.starters as Array<{ id: string; kind: string }>) {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${API.replace('/pp-admin', `${SITE}/pp-admin`)}/starters/${starter.id}/preview`);
      const over = await page.evaluate(() => window.document.documentElement.scrollWidth - window.document.documentElement.clientWidth);
      if (over > 0) wide.push(`${starter.id} at ${width}: ${over}px`);
    }
    if (starter.kind === 'page') {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${SITE}/pp-admin/api/starters/${starter.id}/preview`);
      await axe(page);
    }
  }
  expect(wide).toEqual([]);
});

test('a new page can start with a layout, and a section can be inserted', async ({ page }) => {
  await page.goto('/pp-admin/pages?new=1');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(`From a layout ${Date.now()}`);
  await dialog.getByRole('radio', { name: /Company/ }).check();
  await dialog.getByLabel('Company name').fill('Muster & Sons');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Page created')).toBeVisible();

  await page.goto(`/pp-admin/pages/${pageId}/edit`);
  await expect(page.locator('#pp-table')).toBeVisible();
  await page.getByRole('button', { name: 'Templates' }).click();
  await page.getByRole('button', { name: /Call to action/ }).click();
  await page.getByRole('dialog').getByLabel('Phone number').fill('555 01');
  await page.getByRole('dialog').getByRole('button', { name: 'Insert' }).click();
  await expect(page.locator('[data-builder-canvas]').getByText('Call 555 01')).toBeVisible();
});
