// Plugins in a real browser, against the built admin that the API serves, so that the production
// security policy and the import map are tested. Runs last: it restarts the server.
// Needs `pnpm build` first

import { expect, test } from '@playwright/test';
import { fixtureFiles, zipOf } from '../apps/api/src/test/plugin-helpers';

const SITE = 'http://localhost:3100';
const ADMIN = `${SITE}/pp-admin`;
const API = `${ADMIN}/api`;
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test('install, switch on, use every place, a broken page, switch off and remove', async ({ page }) => {
  test.setTimeout(180_000);
  const violations: string[] = [];
  page.on('console', (message) => { if (message.text().includes('Content Security Policy')) violations.push(message.text()); });

  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const login = await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
  expect(login.ok()).toBe(true);

  // Install
  await page.goto(`${ADMIN}/plugins`);
  await page.getByRole('button', { name: 'Install plugin' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('ZIP file').setInputFiles({ name: 'showcase.zip', mimeType: 'application/zip', buffer: zipOf(fixtureFiles('showcase')) });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog).toContainText('showcase/note');
  await expect(dialog).toContainText('plg_showcase_notes');
  await expect(dialog).toContainText('full rights');
  await expect(dialog.getByRole('button', { name: 'Install' })).toBeDisabled();
  await dialog.getByLabel('I trust this plugin and its author').check();
  await dialog.getByRole('button', { name: 'Install' }).click();

  // Switch on; the server restarts and the admin loads again
  await page.getByRole('switch', { name: 'Activate Showcase' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Activate' }).click();
  const card = page.getByRole('group', { name: 'Showcase' });
  await expect(card.getByText('Active', { exact: true })).toBeVisible({ timeout: 60_000 });

  // Settings from the schema
  await card.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Heading').fill('Hello there');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // Places
  await page.goto(`${ADMIN}/dashboard`);
  await expect(page.getByText('Hello from the plugin')).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Showcase' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Showcase page' })).toBeVisible();

  // A page that throws shows the card, and the rest of the admin works
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Broken page' }).click();
  await expect(page.getByRole('alert')).toContainText('The plugin "Showcase" failed here');
  await expect(page.getByRole('button', { name: 'Deactivate' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Pages', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pages' })).toBeVisible();

  // The block in the builder is not "missing", and is on the public page
  const created = await page.request.post(`${API}/pages`, { data: { title: 'With a note', slug: 'with-a-note' } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.page.id as string;
  await page.goto(`${ADMIN}/pages/${id}/edit`);
  await page.getByRole('button', { name: /^A note of the plugin|^Note/ }).first().click();
  await expect(page.locator('[data-builder-canvas]').getByText('A note of the plugin')).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect.poll(async () => (await page.request.get(`${SITE}/with-a-note`)).text()).toContain('A note of the plugin');
  expect(violations).toEqual([]);

  // Switch off and remove with its data
  await page.goto(`${ADMIN}/plugins`);
  await page.getByRole('switch', { name: 'Activate Showcase' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(card.getByText('Inactive', { exact: true })).toBeVisible({ timeout: 60_000 });
  await card.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByLabel(/Also delete 1 table and the settings/).check();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No plugins are installed.')).toBeVisible();
});
