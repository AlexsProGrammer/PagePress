// The shop plugin in a real browser, against the built admin. Runs last, as it restarts the server.
// Needs `pnpm build` first, which also builds the ZIP of the plugin

import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';

const SITE = 'http://localhost:3100';
const ADMIN = `${SITE}/pp-admin`;
const API = `${ADMIN}/api`;
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test('switch the shop on, make a product with variants, and use it on the site', async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on('console', (message) => { if (message.text().includes('Content Security Policy')) problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));

  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  expect((await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } })).ok()).toBe(true);

  await page.goto(`${ADMIN}/plugins`);
  await page.getByRole('button', { name: 'Install plugin' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('ZIP file').setInputFiles({ name: 'shop.zip', mimeType: 'application/zip', buffer: readFileSync('plugins/shop/shop-0.1.0.zip') });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByLabel('I trust this plugin and its author').check();
  await dialog.getByRole('button', { name: 'Install' }).click();
  await page.getByRole('switch', { name: 'Activate Shop' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByRole('group', { name: 'Shop' }).getByText('Active', { exact: true })).toBeVisible({ timeout: 60_000 });

  // A product, and its variants below the form
  const created = await page.request.post(`${API}/entries`, { data: { type: 'product', title: 'E2E Mug', published: true } });
  expect(created.status()).toBe(201);
  const { entry } = (await created.json()).data;
  await page.goto(`${ADMIN}/content/product/${entry.id}`);
  const panel = page.getByRole('region', { name: 'Variants, stock and shipping' });
  await panel.getByRole('button', { name: 'Add option' }).click();
  await panel.getByLabel('Option 1 name').fill('Colour');
  await panel.getByLabel('Option 1 values').fill('Red, Blue');
  await panel.getByRole('button', { name: 'Create variants' }).click();
  await panel.getByRole('group', { name: 'Colour: Red' }).getByLabel('Price (EUR)').fill('9,50');
  await panel.getByRole('group', { name: 'Colour: Blue' }).getByLabel('Price (EUR)').fill('12');
  await panel.getByRole('button', { name: 'Save variants' }).click();
  await expect(page.getByText('Variants saved')).toBeVisible();

  // The public page: the choice changes price and address without loading again
  await page.goto(`${SITE}${entry.path}`);
  await expect(page.locator('[data-shop="price"]')).toHaveText('€9.50');
  await page.getByLabel('Variant').selectOption({ label: 'Colour: Blue' });
  await expect(page.locator('[data-shop="price"]')).toHaveText('€12.00');
  await expect(page).toHaveURL(/\?variant=/);
  await expect(page.getByRole('button', { name: 'Ordering is not available yet' })).toBeDisabled();

  await page.goto(`${ADMIN}/ext/shop`);
  await page.getByLabel('Price of E2E Mug, Colour: Red').fill('10');
  await page.getByLabel('Stock of E2E Mug, Colour: Red').fill('4');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Price of E2E Mug, Colour: Red')).toHaveValue('10.00');

  await page.goto(`${ADMIN}/ext/shop/import`);
  await page.getByLabel('CSV file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from('title,price\nImported cup,3') });
  await page.getByRole('button', { name: 'Test run' }).click();
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('Products: 1 new');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('Imported');

  await page.goto(`${ADMIN}/ext/shop/settings`);
  await page.getByLabel(/^Way of writing prices/).fill('de-DE');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await page.goto(`${SITE}/products`);
  await expect(page.getByText('E2E Mug')).toBeVisible();
  expect(problems).toEqual([]);
});
