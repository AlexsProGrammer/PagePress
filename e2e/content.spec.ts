// Content types in a real browser: a type is made, an entry written and published

import { expect, test } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
});

test('a new type gets fields, a menu entry, and published entries', async ({ page }) => {
  await page.goto('/pp-admin/types');
  await page.getByLabel('New type').fill('Projects');
  await page.getByRole('button', { name: 'Create type' }).click();

  await page.getByLabel('New field type').selectOption('number');
  await page.getByRole('button', { name: 'Add field' }).click();
  await page.getByLabel('Label', { exact: true }).fill('Budget');
  await page.getByLabel('Key', { exact: true }).fill('budget');
  await page.getByRole('button', { name: 'Save type' }).click();
  await expect(page.getByText('Type saved')).toBeVisible();

  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'Create Entry' }).click();
  await page.getByRole('dialog').getByLabel('Title').fill('Town hall');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();

  await page.getByLabel('Budget').fill('1200');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Budget')).toHaveValue('1200');

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();

  const preview = await page.request.get('http://localhost:3100/projects/town-hall');
  expect(preview.status()).toBe(200);
  expect(await preview.text()).toContain('1200');
});

test('posts keep their own screen and open in the builder', async ({ page }) => {
  await page.goto('/pp-admin/posts?new=1&title=Hello%20world');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await page.getByRole('link', { name: 'Edit in Builder' }).click();
  await expect(page).toHaveURL(/\/entries\/.+\/edit/);
  await expect(page.getByRole('button', { name: /Publish/ }).first()).toBeVisible();
});
