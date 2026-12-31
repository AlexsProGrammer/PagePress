// The page list in a real browser: bulk delete with "Undo", filters and "Back", settings, a phone and the keyboard

import { expect, test } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
});

test('ten pages go to the trash and "Undo" brings them back with their addresses', async ({ page }) => {
  for (let i = 0; i < 10; i++) {
    await page.request.post(`${API}/pages`, { data: { title: `Bulk ${i}`, slug: `bulk-${i}`, published: true } });
  }
  const addresses = async () => {
    const { data } = await (await page.request.get(`${API}/pages?search=Bulk&limit=100`)).json();
    return (data.pages as Array<{ path: string; published: boolean }>).map((p) => `${p.path} ${p.published}`).sort();
  };
  const before = await addresses();
  expect(before).toHaveLength(10);

  await page.goto('/pp-admin/pages?search=Bulk');
  await expect(page.getByRole('link', { name: 'Bulk 0', exact: true })).toBeVisible();
  await page.getByLabel('Select all').check();
  await page.getByRole('toolbar', { name: 'Selected' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('No pages found.')).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'Bulk 0', exact: true })).toBeVisible();
  expect(await addresses()).toEqual(before);
});

test('the filter survives opening a page and "Back", and settings are saved from the side', async ({ page }) => {
  await page.request.post(`${API}/pages`, { data: { title: 'Filtered', slug: 'filtered' } });
  await page.goto('/pp-admin/pages');
  await page.getByRole('textbox', { name: 'Search pages' }).fill('Filtered');
  await expect(page).toHaveURL(/search=Filtered/);
  await page.getByRole('link', { name: 'Filtered', exact: true }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.goBack();
  await expect(page.getByRole('textbox', { name: 'Search pages' })).toHaveValue('Filtered');

  await page.getByRole('button', { name: 'Settings of Filtered' }).click();
  const panel = page.getByRole('dialog', { name: 'Page settings' });
  await panel.getByLabel('Title in search results').fill('Found by search');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings of Filtered' }).click();
  await expect(panel.getByLabel('Title in search results')).toHaveValue('Found by search');
});

test('a page can be moved to the trash and restored on a phone with the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.request.post(`${API}/pages`, { data: { title: 'Pocket', slug: 'pocket' } });
  await page.goto('/pp-admin/pages?search=Pocket');

  await page.getByRole('button', { name: 'Actions for Pocket' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Move to trash' }).press('Enter');
  await expect(page.getByText('No pages found.')).toBeVisible();

  await page.goto('/pp-admin/trash');
  await page.getByRole('button', { name: 'Restore Pocket' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Restore Pocket' })).toHaveCount(0);
  await page.goto('/pp-admin/pages?search=Pocket');
  await expect(page.getByRole('link', { name: 'Pocket', exact: true })).toBeVisible();
});
