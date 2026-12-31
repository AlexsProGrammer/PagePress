// From an empty database to the first published page, then the dashboard

import { expect, test } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test('empty database → setup → new page → heading → publish → visible on the website', async ({ page }) => {
  // The file name makes this run first, while the shared database is still empty
  await page.goto('/pp-admin/pages');
  await expect(page).toHaveURL(/\/setup$/);

  await page.getByLabel('Setup Token').fill('e2e-setup-token');
  await page.getByLabel('Username').fill(USER.username);
  await page.getByLabel('Email Address').fill(USER.email);
  await page.getByLabel('Password', { exact: true }).fill('short');
  await expect(page.getByRole('list', { name: 'Password rules' })).toContainText('A number: missing');
  await page.getByLabel('Password', { exact: true }).fill(USER.password);
  await page.getByLabel('Confirm Password').fill(USER.password);
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Site Name').fill('First Site');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('radio', { name: /Welcome page/ })).toBeChecked();
  await page.getByRole('button', { name: 'Complete Setup' }).click();

  await expect(page.getByRole('heading', { level: 1, name: /Welcome back/ })).toBeVisible();
  await page.goto('/pp-admin/setup');
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('region', { name: 'Quick actions' }).getByRole('link', { name: 'New page' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create New Page' });
  await dialog.getByLabel('Title').fill('About us');
  await dialog.getByRole('button', { name: /^Create/ }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto('/pp-admin/dashboard');
  await page.getByRole('region', { name: 'Continue working' }).getByRole('link', { name: 'About us' }).click();
  await expect(page).toHaveURL(/\/pages\/.+\/edit$/);

  // Drag a heading onto the canvas
  await page.getByText('Heading', { exact: true }).first().dragTo(page.locator('[data-builder-canvas]').first());
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect.poll(async () => (await page.request.get('http://localhost:3100/about-us')).text()).toMatch(/<h[1-6]/);
});

test('no registration without an invite, and a bad invite link says so', async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.context().clearCookies();

  await page.goto('/pp-admin/register');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Create one')).toHaveCount(0);

  await page.goto('/pp-admin/register?invite=not-a-token');
  await expect(page.getByRole('heading', { name: 'This invite link does not work' })).toBeVisible();
  await expect(page.getByLabel('Username')).toHaveCount(0);
});
