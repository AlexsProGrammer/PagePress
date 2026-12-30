// Style classes in a real browser: a class made from an element is shown on the site and can be edited from its chip

import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  const login = await page.request.post(`${API}/auth/login`, {
    data: { identifier: USER.username, password: USER.password },
  });
  expect(login.ok()).toBe(true);
});

const node = (name: string, parent: string | null, props: object, nodes: string[] = []) => ({
  type: { resolvedName: name }, isCanvas: name === 'Container' || name === 'Section', props, displayName: name,
  custom: {}, hidden: false, nodes, linkedNodes: {}, parent,
});

async function createPage(page: Page, slug: string, contentJson: object) {
  const response = await page.request.post(`${API}/pages`, { data: { title: slug, slug, contentJson, published: true } });
  return (await response.json()).data.page.id as string;
}

const canvas = (page: Page) => page.locator('[data-builder-canvas]');
const status = (page: Page) => page.getByRole('status').first();

test('a class made from a styled heading is shown on the site and can be edited from its chip', async ({ page }) => {
  const stamp = Date.now();
  const slug = `classes-${stamp}`;
  const id = await createPage(page, slug, {
    ROOT: node('Container', null, { padding: 24 }, ['title']),
    title: node('Heading', 'ROOT', {
      text: 'Hello', htmlContent: 'Hello', level: 2,
      advancedStyling: { typography: { color: '#ff0000' } },
    }),
  });

  await page.goto(`/pp-admin/pages/${id}/edit`);
  await expect(canvas(page).locator('h2')).toHaveText('Hello');

  // Make a class from the heading: its styling moves into the class
  await canvas(page).locator('h2').click();
  await page.getByRole('button', { name: 'General' }).click();
  await page.getByRole('button', { name: 'Create Class' }).click();
  await page.getByPlaceholder('e.g., primary-button, hero-section').fill('hero-title');
  await page.getByRole('button', { name: 'Create & Apply' }).click();
  // The new class is open for editing, with the element's former styling in it
  await expect(page.getByText('You are editing .hero-title')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('You are editing')).toHaveCount(0);

  // Published, the page uses the class, and its CSS is written once
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(status(page)).toHaveText('Published');
  const html = await (await page.request.get(`http://localhost:3100/${slug}`)).text();
  expect(html).toContain('hero-title');
  expect(html).toMatch(/\.hero-title \{\s*color: #ff0000;/);

  // The chip opens the class for editing again. The count is of saved content, so it is 1 now
  await page.locator('button[aria-pressed]', { hasText: 'hero-title' }).click();
  await expect(page.getByText('You are editing .hero-title, used 1 time')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('You are editing')).toHaveCount(0);
});
