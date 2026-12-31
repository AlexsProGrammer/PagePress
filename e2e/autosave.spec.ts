// Autosave in a real browser: what the user typed ends up in the database

import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };
let count = 0;

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const login = await page.request.post(`${API}/auth/login`, {
    data: { identifier: USER.username, password: USER.password },
  });
  expect(login.ok()).toBe(true);
});

/** A page with one heading, opened in the builder */
async function openNewPage(page: Page) {
  const title = `Autosave ${Date.now()}-${++count}`;
  const contentJson = {
    ROOT: {
      type: { resolvedName: 'Container' }, isCanvas: true, props: { padding: 24 }, displayName: 'Container',
      custom: {}, hidden: false, nodes: ['head'], linkedNodes: {}, parent: null,
    },
    head: {
      type: { resolvedName: 'Heading' }, isCanvas: false, displayName: 'Heading', custom: {}, hidden: false,
      props: { text: 'Start', htmlContent: 'Start', level: 2 }, nodes: [], linkedNodes: {}, parent: 'ROOT',
    },
  };
  const response = await page.request.post(`${API}/pages`, { data: { title, contentJson } });
  const id: string = (await response.json()).data.page.id;

  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect(heading(page)).toBeVisible();
  return id;
}

const heading = (page: Page) => page.locator('[data-builder-canvas] h2');
const status = (page: Page) => page.getByRole('status').first();

async function editHeading(page: Page) {
  await heading(page).dblclick();
  await expect(page.locator('[data-builder-canvas] .ProseMirror')).toBeFocused();
}

/** The heading as the database has it */
async function storedText(page: Page, id: string): Promise<string> {
  const { data } = await (await page.request.get(`${API}/pages/${id}`)).json();
  return (data.page.draftJson ?? data.page.contentJson).head.props.text;
}

test('keeps what is typed at 1 second and at 42 seconds', async ({ page }) => {
  const id = await openNewPage(page);
  const opened = Date.now();
  const at = (seconds: number) => page.waitForTimeout(Math.max(0, opened + seconds * 1000 - Date.now()));

  await at(1);
  await editHeading(page);
  await page.keyboard.type(' first');
  await at(42);
  await page.keyboard.type(' second');

  await expect.poll(() => storedText(page, id), { timeout: 10_000 }).toBe('Start first second');
  await expect(status(page)).toHaveText('Draft saved');
});

test('sends nothing when a page is only opened', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') writes.push(`${request.method()} ${request.url()}`);
  });
  await openNewPage(page);
  writes.length = 0;

  await heading(page).click();
  await page.waitForTimeout(20_000);

  expect(writes.filter((write) => write.includes('/pages/'))).toEqual([]);
  await expect(status(page)).toHaveText('Draft saved');
});

test('sends a change made offline once the connection is back', async ({ page, context }) => {
  const id = await openNewPage(page);
  // The rich text editor is a separate file that loads on the first edit (plan 19). Load it while online,
  // so the test measures editing offline, not loading the editor offline
  await editHeading(page);
  await page.keyboard.press('Escape');
  await context.setOffline(true);
  await editHeading(page);
  await page.keyboard.type(' offline');
  await expect(status(page)).toHaveText('Not saved', { timeout: 10_000 });

  await context.setOffline(false);
  await expect(status(page)).toHaveText('Draft saved', { timeout: 35_000 });
  expect(await storedText(page, id)).toBe('Start offline');
});

test('offers the local copy of changes that never reached the server', async ({ page }) => {
  const id = await openNewPage(page);
  await page.route('**/draft', (route) => route.abort());
  await editHeading(page);
  await page.keyboard.type(' kept');
  await expect(status(page)).toHaveText('Not saved', { timeout: 10_000 });

  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.getByText(/Unsaved changes from .* were found/)).toBeVisible();
  await page.unroute('**/draft');
  await page.getByRole('button', { name: 'Restore' }).click();

  await expect(heading(page)).toContainText('Start kept');
  await expect.poll(() => storedText(page, id), { timeout: 10_000 }).toBe('Start kept');

  // Once saved, the copy is gone
  await page.reload();
  await expect(heading(page)).toContainText('Start kept');
  await expect(page.getByText(/were found/)).toBeHidden();
});

test('saves at once with Ctrl+S from a text field, and before leaving', async ({ page }) => {
  const id = await openNewPage(page);
  await editHeading(page);
  await page.keyboard.type(' now');
  const saved = page.waitForResponse('**/draft', { timeout: 1500 });
  await page.keyboard.press('Control+s');
  expect((await saved).ok()).toBe(true);
  expect(await storedText(page, id)).toBe('Start now');

  await page.keyboard.type(' leaving');
  await page.locator('.lucide-arrow-left').click();
  await expect(page).toHaveURL(/\/pp-admin\/pages$/);
  expect(await storedText(page, id)).toBe('Start now leaving');
});

test('asks for the password on top of the builder when the session ends, then saves', async ({ page, context }) => {
  const id = await openNewPage(page);
  await context.clearCookies();
  await editHeading(page);
  await page.keyboard.type(' after');

  const dialog = page.getByRole('alertdialog', { name: 'Your session has ended' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(heading(page)).toContainText('Start after');

  // A wrong password keeps the dialog and the page
  await dialog.getByLabel(/Password for/).fill('Wrong-Password-1');
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Invalid credentials');

  await dialog.getByLabel(/Password for/).fill(USER.password);
  await dialog.getByRole('button', { name: 'Sign in' }).click();

  await expect(dialog).toBeHidden();
  await expect.poll(() => storedText(page, id), { timeout: 10_000 }).toBe('Start after');
  await expect(status(page)).toHaveText('Draft saved');
});

test('shows why a guard stopped the save, and keeps what was typed', async ({ page }) => {
  const id = await openNewPage(page);
  // What the API answers when a `page.beforeSave` guard throws HookAbort (see hooks-api.test.ts)
  const reason = 'This word is not allowed on this site';
  await page.route(`**${API}/pages/${id}/draft`, (route) => route.fulfill({
    status: 422, json: { success: false, error: reason },
  }));

  await editHeading(page);
  await page.keyboard.type(' stopped');

  await expect(page.getByText(reason)).toBeVisible({ timeout: 10_000 });
  await expect(heading(page)).toContainText('Start stopped');
  expect(await storedText(page, id)).toBe('Start');

  // Nothing is lost: once the guard lets it through, the next change saves everything
  await page.unroute(`**${API}/pages/${id}/draft`);
  await page.keyboard.type(' saved');
  await expect.poll(() => storedText(page, id), { timeout: 20_000 }).toBe('Start stopped saved');
});
