// The script manager in a real browser: a script is written in the admin, consent decides whether it
// runs, and its errors come back with the line

import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const PUBLIC = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

async function login(page: Page) {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const answer = await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
  expect(answer.ok()).toBe(true);
}

/** A published page that holds the consent banner */
async function bannerPage(page: Page, slug: string) {
  const node = (type: string, extra: object) => ({
    type: { resolvedName: type }, props: {}, displayName: type, custom: {}, hidden: false, linkedNodes: {}, nodes: [], ...extra,
  });
  const contentJson = { ROOT: node('Container', { isCanvas: true, nodes: ['b'] }), b: node('ConsentBanner', { parent: 'ROOT' }) };
  const answer = await page.request.post(`${API}/pages`, { data: { title: slug, slug, contentJson, published: true } });
  expect(answer.ok()).toBe(true);
}

test.beforeEach(async ({ page }) => { await login(page); });

test.afterAll(async ({ browser }) => {
  // Other tests share the site
  const page = await browser.newPage();
  await login(page);
  const { data } = await (await page.request.get(`${API}/scripts`)).json();
  for (const script of data.scripts) await page.request.delete(`${API}/scripts/${script.id}`);
  await page.close();
});

test('a marketing script written in the admin runs only after consent', async ({ page, browser }) => {
  await bannerPage(page, 'consent-test');
  await page.goto('/pp-admin/scripts/new');
  await page.getByLabel('Name').fill('Ads');
  await page.locator('.monaco-editor .view-lines').click();
  await expect(page.locator('.monaco-editor')).toHaveClass(/focused/);
  // Not typed key by key: the editor would accept its suggestions on the way
  await page.keyboard.insertText('window.adsRan = true');
  await page.getByLabel('Consent').selectOption('marketing');
  await page.getByRole('switch', { name: 'Enabled' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Ads' })).toBeVisible();

  // The history compares the saved version with the editor
  await page.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('list', { name: 'Versions' }).getByRole('button')).toHaveCount(1);
  await expect(page.locator('.monaco-diff-editor')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();

  // The list shows the switch, the place and the order buttons
  await page.goto('/pp-admin/scripts');
  await expect(page.getByRole('switch', { name: 'Ads on' })).toBeChecked();
  await expect(page.getByText('JavaScript · Head · Whole site')).toBeVisible();

  const visitor = await browser.newContext();
  const view = await visitor.newPage();
  await view.goto(`${PUBLIC}/consent-test`);
  await expect(view.getByRole('dialog')).toBeVisible();
  expect(await view.content()).not.toContain('adsRan');

  await view.getByRole('button', { name: 'Accept all' }).click();
  await expect.poll(() => view.evaluate(() => (window as { adsRan?: boolean }).adsRan)).toBe(true);
  await expect(view.getByRole('dialog')).toBeHidden();

  // The choice can be changed again
  await view.getByRole('button', { name: 'Privacy settings' }).click();
  await view.getByRole('button', { name: 'Only necessary' }).click();
  await expect.poll(() => view.evaluate(() => (window as { adsRan?: boolean }).adsRan)).toBeUndefined();
  await visitor.close();
});

test('reports errors of short and of deferred scripts with their line', async ({ page }) => {
  const create = async (name: string, extra: object) => {
    const answer = await page.request.post(`${API}/scripts`, {
      data: { name, type: 'js', code: '// first line\nnotThere();', enabled: true, ...extra },
    });
    return (await answer.json()).data.id as string;
  };
  const short = await create('Short', {});
  const file = await create('Deferred', { loading: 'defer' });
  await page.goto(`${PUBLIC}/consent-test`);

  for (const id of [short, file]) {
    await expect.poll(async () => (await (await page.request.get(`${API}/scripts/${id}`)).json()).data.errors[0]?.line).toBe(2);
  }

  await page.goto('/pp-admin/scripts');
  await expect(page.getByText('notThere is not defined (line 2) on /consent-test').first()).toBeVisible();
});
