// The API, webhooks, export and import in a real browser

import { expect, test } from '@playwright/test';

const API = '/pp-admin/api';
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
});

test('a key is shown once and works, and a webhook into a private network is refused', async ({ page, request }) => {
  await page.goto('/pp-admin/developers');
  await page.getByLabel('Name of the key').fill('Browser key');
  await page.getByLabel('pages.read', { exact: true }).check();
  await page.getByRole('button', { name: 'Create key' }).click();
  const key = await page.getByTestId('secret').innerText();
  const headers = { Authorization: `Bearer ${key}` };
  expect((await request.get(`${SITE}/api/v1/pages`, { headers })).status()).toBe(200);
  expect((await request.post(`${SITE}/api/v1/pages`, { headers, data: { title: 'No' } })).status()).toBe(403);
  await page.reload();
  await expect(page.getByText('Browser key')).toBeVisible();
  await expect(page.getByText(key)).toHaveCount(0);

  await page.getByLabel('Name of the webhook').fill('Inside');
  await page.getByLabel('Address', { exact: true }).fill('http://169.254.169.254/');
  await page.getByLabel('page.published').check();
  await page.getByRole('button', { name: 'Add webhook' }).click();
  await expect(page.getByText("This webhook address points into a private network")).toBeVisible();
});

test('the site is exported, and the file is checked and imported again', async ({ page }) => {
  await page.request.post(`${API}/pages`, { data: { title: 'Moving page', slug: 'moving-page', published: true } });
  await page.goto('/pp-admin/transfer');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download file' }).click();
  const file = await (await download).path();

  await page.request.put(`${API}/pages/${await idOf()}`, { data: { title: 'Renamed page' } });
  await page.getByLabel('Site file').setInputFiles({ name: 'site.tar', mimeType: 'application/x-tar', buffer: (await import('fs')).readFileSync(file) });
  await expect(page.getByRole('cell', { name: 'Moving page' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Choice for Moving page' }).click();
  await page.getByRole('option', { name: 'Replace with the file' }).click();
  await page.getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByText(/1 replaced/)).toBeVisible();

  async function idOf(): Promise<string> {
    const { data } = await (await page.request.get(`${API}/pages?search=Moving`)).json();
    return data.pages[0].id;
  }
});
