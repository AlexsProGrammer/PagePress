// The code panel, the shortcuts and the selection of several elements in a real browser

import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const login = await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
  expect(login.ok()).toBe(true);
});

const node = (name: string, parent: string | null, props: object, nodes: string[] = [], isCanvas = false) => ({
  type: { resolvedName: name }, isCanvas, props, displayName: name, custom: {}, hidden: false, nodes, linkedNodes: {}, parent,
});

const CONTENT = {
  ROOT: node('Container', null, { padding: 24 }, ['code', 'first', 'second'], true),
  code: node('HTMLBlock', 'ROOT', { html: '<p class="probe">Block</p>', css: '', javascript: '' }),
  first: node('Button', 'ROOT', { text: 'First' }),
  second: node('Button', 'ROOT', { text: 'Second' }),
};

async function open(page: Page) {
  const slug = `productivity-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const response = await page.request.post(`${API}/pages`, { data: { title: slug, slug, contentJson: CONTENT } });
  const id: string = (await response.json()).data.page.id;
  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect(canvas(page).getByText('Second')).toBeVisible({ timeout: 30_000 });
  return id;
}

const canvas = (page: Page) => page.locator('[data-builder-canvas]');
const panel = (page: Page) => page.getByRole('region', { name: 'Code panel' });

async function draft(page: Page, id: string) {
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('status').first()).toHaveText('Draft saved');
  const { data } = await (await page.request.get(`${API}/pages/${id}`)).json();
  return (data.page.draftJson ?? data.page.contentJson) as Record<string, { props: Record<string, unknown>; nodes: string[] }>;
}

test('code panel: CSS shows while typing, JavaScript runs on Run, and shortcuts stay quiet', async ({ page }) => {
  const id = await open(page);
  await canvas(page).getByText('Block', { exact: true }).click();
  await page.getByTestId('inspector').getByRole('button', { name: 'CSS', exact: true }).click();
  await expect(panel(page).locator('.monaco-editor')).toBeVisible({ timeout: 30_000 });

  await panel(page).locator('.monaco-editor .view-lines').click();
  await page.keyboard.type('.probe { color: rgb(255, 0, 0); }');
  await expect(canvas(page).getByText('Block', { exact: true })).toHaveCSS('color', 'rgb(255, 0, 0)');

  // Keys of the builder act in the editor, not on the page
  for (const key of ['Delete', 'Backspace', 'Control+d', 'Control+g', 'Alt+ArrowDown', '2', '/']) await page.keyboard.press(key);
  await expect(canvas(page).getByText('Block', { exact: true })).toBeVisible();
  await expect(page.getByRole('tree', { name: 'Page structure' })).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Search blocks' })).toBeHidden();

  await panel(page).getByRole('tab', { name: 'JavaScript' }).click();
  await panel(page).locator('.monaco-editor .view-lines').click();
  await page.keyboard.type('console.log(document.querySelector(".probe").textContent + " ran")');
  await expect(panel(page).getByRole('list', { name: 'Console' })).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Run' }).click();
  await expect(panel(page).getByRole('list', { name: 'Console' })).toContainText('Block ran');

  const saved = await draft(page, id);
  expect(Object.keys(saved)).toHaveLength(4);
  expect(saved.code!.props.javascript).toContain('console.log');
});

test('several elements with Shift, wrapping, and the command menu', async ({ page }) => {
  const id = await open(page);
  await canvas(page).getByText('First').click();
  await canvas(page).getByText('Second').click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('inspector').getByText('2 elements selected', { exact: false })).toBeVisible();
  await page.keyboard.press('Control+g');

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search commands' }).fill('Undo');
  await page.keyboard.press('Enter');
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');

  expect((await draft(page, id)).ROOT!.nodes).toEqual(['code', 'first', 'second']);
});

test('copy and paste go over the system clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const id = await open(page);
  await canvas(page).getByText('First').click();
  await page.keyboard.press('Control+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('pagepress/nodes');
  await page.keyboard.press('Control+v');
  await expect(canvas(page).getByText('First')).toHaveCount(2);

  await page.evaluate(() => navigator.clipboard.writeText('A pasted title\n\nAnd a sentence below it.'));
  await page.keyboard.press('Control+v');
  await expect(canvas(page).getByRole('heading', { name: 'A pasted title' })).toBeVisible();
  expect((await draft(page, id)).ROOT!.nodes).toHaveLength(6);
});
