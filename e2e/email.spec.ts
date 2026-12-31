// A forgotten password, from the login page to the captured email and back, and a scheduled page

import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

async function login(page: Page) {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const answer = await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
  expect(answer.ok()).toBe(true);
}

test('a forgotten password is set again with the link from the email', async ({ page, browser }) => {
  await login(page);
  // Somebody else, so that the password of the other tests stays
  const forgetful = { username: 'forgetful', email: 'forgetful@example.test', password: 'Test-Password-1', role: 'editor' };
  await page.request.post(`${API}/users`, { data: forgetful });

  const visitor = await browser.newContext();
  const view = await visitor.newPage();
  await view.goto('/pp-admin/login');
  await view.getByRole('link', { name: 'Forgot your password?' }).click();
  await view.getByLabel('Email', { exact: true }).fill(forgetful.email);
  await view.getByRole('button', { name: 'Send link' }).click();
  await expect(view.getByRole('status')).toContainText('an email is on its way');

  await page.goto('/pp-admin/email?tab=log');
  const subject = page.getByRole('row', { name: new RegExp(forgetful.email) }).getByRole('button', { name: /new password/ });
  await expect(async () => {
    await page.reload();
    await expect(subject).toBeVisible({ timeout: 1000 });
  }).toPass();
  await subject.click();
  const text = await page.getByLabel('Plain text version').innerText();
  const token = /token=([0-9a-f]+)/.exec(text)![1];

  await view.goto(`/pp-admin/reset-password?token=${token}`);
  await view.getByLabel('New password', { exact: true }).fill('Another-Password-2');
  await view.getByRole('button', { name: 'Save password' }).click();
  await expect(view.getByRole('status')).toContainText('The password was changed');
  const answer = await view.request.post(`${API}/auth/login`, { data: { identifier: forgetful.email, password: 'Another-Password-2' } });
  expect(answer.ok()).toBe(true);
  await visitor.close();
});

test('a page is scheduled from the list of pages', async ({ page }) => {
  await login(page);
  await page.request.post(`${API}/pages`, { data: { title: 'Coming soon', slug: 'coming-soon' } });
  await page.goto('/pp-admin/pages?q=Coming');
  await page.getByRole('button', { name: 'Actions for Coming soon' }).click();
  await page.getByRole('menuitem', { name: 'Schedule…' }).click();
  await page.getByLabel('Publish at').fill('2099-01-01T09:00');
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByText(/Scheduled Jan 1, 2099/)).toBeVisible();
});
