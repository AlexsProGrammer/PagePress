// The builder layout in a real browser: adding by click and keyboard, the structure, the inspector,
// the preview and the panels

import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };
/** The labels of the inspector before the new layout, by element */
const BEFORE = JSON.parse(readFileSync(new URL('./fixtures/inspector-settings.json', import.meta.url), 'utf8')) as Record<string, string[]>;
/** Labels that have another name now: the state is chosen at the top of the inspector */
const RENAMED = ['Styling State'];
/** The code is written in the panel at the bottom, so its hints are gone from the inspector */
const MOVED = ['Write your custom HTML markup'];

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const login = await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
  expect(login.ok()).toBe(true);
});

const node = (name: string, parent: string | null, props: object, nodes: string[] = [], isCanvas = false) => ({
  type: { resolvedName: name }, isCanvas, props, displayName: name, custom: {}, hidden: false, nodes, linkedNodes: {}, parent,
});

async function open(page: Page, content?: object) {
  const slug = `builder-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const response = await page.request.post(`${API}/pages`, { data: { title: slug, slug, contentJson: content } });
  const id: string = (await response.json()).data.page.id;
  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect(canvas(page)).toBeVisible({ timeout: 30_000 });
  return id;
}

const canvas = (page: Page) => page.locator('[data-builder-canvas]');
const tree = (page: Page) => page.getByRole('tree', { name: 'Page structure' });
const inspector = (page: Page) => page.getByTestId('inspector');
const rail = (page: Page, name: string) => page.getByRole('navigation', { name: 'Builder panels' }).getByRole('button', { name });

const HEADING = {
  ROOT: node('Container', null, { padding: 24 }, ['head'], true),
  head: node('Heading', 'ROOT', { text: 'Hello', htmlContent: 'Hello', level: 2 }),
};

test('a page with a header section, two columns, text, image and button, only with clicks and keys', async ({ page }) => {
  const id = await open(page);

  const start = page.getByRole('group', { name: 'Start this page' });
  await start.getByRole('button', { name: 'Start with a section' }).click();
  await start.getByRole('button', { name: '1/2 + 1/2' }).click();
  await expect(canvas(page).locator('section')).toHaveCount(1);

  // Text into the first column: its "+" opens the search, Enter adds
  await canvas(page).getByRole('button', { name: 'Add an element', exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Search blocks' }).fill('text');
  await page.keyboard.press('Enter');
  await expect(canvas(page).getByText(/Lorem ipsum/)).toBeVisible();

  // Image into the second column, by the keyboard
  await canvas(page).getByRole('button', { name: 'Add an element', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Search blocks' }).fill('image');
  await page.keyboard.press('Enter');

  // The image is selected, so the button goes after it
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: 'Search blocks' }).fill('button');
  await page.keyboard.press('Enter');
  await expect(canvas(page).getByText('Click me')).toBeVisible();

  await page.keyboard.press('Control+s');
  await expect(page.getByRole('status').first()).toHaveText('Draft saved');
  const { data } = await (await page.request.get(`${API}/pages/${id}`)).json();
  const nodes = (data.page.draftJson ?? data.page.contentJson) as Record<string, { type: { resolvedName: string }; nodes: string[] }>;
  const shape = (key: string): string => {
    const n = nodes[key]!;
    return n.nodes.length ? `${n.type.resolvedName}(${n.nodes.map(shape).join(',')})` : n.type.resolvedName;
  };
  expect(shape('ROOT')).toBe('Container(Section(Row(Column(Text),Column(Image,Button))))');
});

test('the panels: a second click closes, keys 1 to 5, and the width is remembered', async ({ page }) => {
  await open(page, HEADING);
  await rail(page, 'Structure').click();
  await expect(tree(page)).toBeVisible();
  await rail(page, 'Structure').click();
  await expect(tree(page)).toBeHidden();
  await page.keyboard.press('2');
  await expect(tree(page)).toBeVisible();
  for (const [key, label] of [['1', 'Add'], ['3', 'Templates'], ['4', 'Media'], ['5', 'Theme']]) {
    await page.keyboard.press(key!);
    await expect(rail(page, label!)).toHaveAttribute('aria-pressed', 'true');
  }

  const handle = page.getByRole('separator', { name: 'Width of the left panel' });
  await handle.focus();
  const before = Number(await handle.getAttribute('aria-valuenow'));
  await page.keyboard.press('ArrowRight');
  await page.reload();
  await expect(handle).toHaveAttribute('aria-valuenow', String(before + 16));
});

test('the structure: search, rename, hide, several at once, and marks', async ({ page }) => {
  await open(page, {
    ROOT: node('Container', null, {}, ['a', 'b', 'c'], true),
    a: node('Heading', 'ROOT', { text: 'One', htmlContent: 'One' }),
    b: node('Text', 'ROOT', { text: 'Two', htmlContent: 'Two' }),
    c: node('Button', 'ROOT', { text: 'Three', visibilityRules: { enabled: true, match: 'all', rules: [] } }),
  });
  await rail(page, 'Structure').click();
  const item = (name: string) => tree(page).getByRole('treeitem').filter({ hasText: name });

  await page.getByRole('textbox', { name: 'Search structure' }).fill('head');
  await expect(tree(page).getByRole('treeitem')).toHaveCount(2);
  await page.getByRole('textbox', { name: 'Search structure' }).fill('');
  await expect(item('Button').getByRole('img', { name: 'Has a condition' })).toBeVisible();

  await item('Heading').dblclick();
  await page.getByRole('textbox', { name: 'Element name' }).fill('Title');
  await page.keyboard.press('Enter');
  await expect(item('Title')).toBeVisible();

  await item('Title').click();
  await item('Text').click({ modifiers: ['Control'] });
  await expect(inspector(page).getByText('2 elements selected')).toBeVisible();
  await item('Title').getByRole('button', { name: 'Hide Title' }).click();
  await expect(tree(page).getByRole('img', { name: 'Hidden on this device' })).toHaveCount(2);

  await item('Text').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(tree(page).getByRole('treeitem')).toHaveCount(2);
});

test('the inspector: search, dot, reset, state and device', async ({ page }) => {
  await open(page, HEADING);
  await canvas(page).locator('h2').click();
  const panel = inspector(page);

  await panel.getByRole('textbox', { name: 'Search settings' }).fill('shadow');
  await expect(panel.getByRole('button', { name: 'Border' })).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByText('Box Shadow', { exact: true })).toBeVisible();
  await panel.getByRole('textbox', { name: 'Search settings' }).fill('');

  // Spacing on the canvas, with the keys of its handle
  await page.getByRole('button', { name: 'Drag padding top' }).press('ArrowUp');
  await panel.getByRole('tab', { name: 'Style' }).click();
  const spacing = panel.getByRole('region', { name: 'Spacing' });
  await expect(spacing.getByRole('img', { name: 'Has changes' })).toBeVisible();
  const values = spacing.getByRole('list', { name: 'Values of Spacing' });
  await expect(values).toContainText('Element');
  await values.getByRole('button', { name: 'Reset padding › top' }).click();
  await expect(spacing.getByRole('img', { name: 'Has changes' })).toBeHidden();

  await panel.getByRole('button', { name: 'Edit Tablet styles' }).click();
  await expect(panel.getByRole('button', { name: 'Edit Tablet styles' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'State: Normal' }).click();
  await page.getByRole('menuitem', { name: ':hover' }).click();
  await expect(panel.getByRole('button', { name: 'State: :hover' })).toBeVisible();
});

test('every setting that existed before can still be found', async ({ page }) => {
  test.setTimeout(240_000);
  const types = Object.keys(BEFORE);
  const canvasTypes = ['Container', 'Section', 'Row', 'Column', 'Div'];
  const content: Record<string, object> = { ROOT: node('Container', null, {}, types.map((t) => `n${t}`), true) };
  for (const t of types) {
    content[`n${t}`] = node(t, 'ROOT', { metadata: { elementId: `pp-n${t}`, customName: `X-${t}`, appliedClasses: [] } }, [], canvasTypes.includes(t));
  }
  await open(page, content);
  await rail(page, 'Structure').click();

  const missing: Record<string, string[]> = {};
  for (const type of types) {
    await tree(page).getByText(`X-${type}`, { exact: true }).click();
    const found = new Set<string>();
    for (const tab of ['Content', 'Style', 'Advanced']) {
      await inspector(page).getByRole('tab', { name: tab }).click();
      const closed = inspector(page).locator('h3 > button[aria-expanded="false"]');
      while (await closed.count()) await closed.first().click();
      for (const text of await inspector(page).locator('label, h3, h4').allInnerTexts()) found.add(text.trim().toLowerCase());
    }
    const gone = BEFORE[type]!.filter((label) => ![...RENAMED, ...MOVED].includes(label) && !found.has(label.toLowerCase()));
    if (gone.length) missing[type] = gone;
  }
  expect(missing).toEqual({});
});

test('the preview is the public page of the draft in a frame', async ({ page }) => {
  await open(page, HEADING);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const frame = page.frameLocator('iframe[title="Preview"]');
  await expect(frame.locator('h2')).toHaveText('Hello');
  // As visitors get it: nothing of the editor
  await expect(frame.locator('[data-builder-canvas]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(canvas(page).locator('h2')).toBeVisible();
});

test('"Back" leads to where the builder was opened from, and a small screen says so', async ({ page }) => {
  const id = await open(page, HEADING);
  await page.goto('/pp-admin/dashboard');
  await page.locator(`a[href="/pp-admin/pages/${id}/edit"]`).first().click();
  await expect(canvas(page)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect(page.getByRole('heading', { name: 'Please use a larger screen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Preview' })).toBeVisible();
  await page.getByRole('button', { name: 'Page settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Page settings' })).toBeVisible();
});

test('axe finds no serious problem in the panels', async ({ page }) => {
  await open(page, HEADING);
  const found: string[] = [];
  const serious = async (name: string) => {
    const { violations } = await new AxeBuilder({ page }).exclude('[data-builder-canvas]').analyze();
    found.push(...violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`));
  };
  await canvas(page).locator('h2').click();
  for (const panel of ['Structure', 'Templates', 'Media', 'Theme', 'Add']) {
    await rail(page, panel).click();
    await page.waitForLoadState('networkidle');
    await serious(panel);
  }
  for (const tab of ['Style', 'Advanced']) {
    await inspector(page).getByRole('tab', { name: tab }).click();
    await serious(tab);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await expect(page.getByRole('dialog')).toBeVisible();
  await serious('search');
  expect(found).toEqual([]);
});
