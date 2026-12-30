// The Settings page in a real browser: errors are visible, and what is saved is still there

import { expect, test } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const login = await page.request.post(`${API}/auth/login`, {
    data: { identifier: USER.username, password: USER.password },
  });
  expect(login.ok()).toBe(true);
  await page.goto('/pp-admin/settings');
});

test('shows an error on another tab, then saves and keeps every change', async ({ page }) => {
  const saveButton = page.getByRole('button', { name: 'Save Settings' });
  await expect(page.getByLabel('Site Title')).toBeVisible();
  await expect(saveButton).toHaveCount(0);

  await page.getByRole('tab', { name: 'Branding' }).click();
  await page.getByLabel('Logo').fill('http://example.com/logo.png');
  await page.getByRole('tab', { name: 'General' }).click();
  await saveButton.click();

  await expect(page.getByRole('tab', { name: 'Branding' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Choose an uploaded file')).toBeVisible();
  await expect(page.getByLabel('Logo')).toBeFocused();

  await page.getByLabel('Logo').fill('/uploads/logo.png');
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByLabel('Site Title').fill('Browser Site');
  await page.getByRole('tab', { name: 'SEO' }).click();
  await page.getByRole('switch').click();
  await saveButton.click();
  await expect(saveButton).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel('Site Title')).toHaveValue('Browser Site');
  // The homepage list shows the current page, and was not emptied by the form
  await expect(page.getByRole('combobox', { name: 'Homepage' })).toContainText('Home');
  await expect(saveButton).toHaveCount(0);
  await page.getByRole('tab', { name: 'Branding' }).click();
  await expect(page.getByLabel('Logo')).toHaveValue('/uploads/logo.png');
  await page.getByRole('tab', { name: 'SEO' }).click();
  await expect(page.getByRole('switch')).not.toBeChecked();
});
