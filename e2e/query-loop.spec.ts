// Query loops and entry templates in a real browser: the canvas shows real entries, and the public
// page the same ones

import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

type Json = Record<string, unknown>;

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
});

async function send(page: Page, method: 'post' | 'put', path: string, data: Json = {}) {
  const response = await page.request[method](`${API}${path}`, { data });
  const body = await response.json();
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  return body.data;
}

const node = (type: string, props: Json, parent: string | null, nodes: string[] = []): Json => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {},
  isCanvas: ['Container', 'QueryLoop'].includes(type), displayName: type, custom: {}, hidden: false,
});

test('a loop shows entries on the canvas and the site, and a template shows each entry', async ({ page }) => {
  await send(page, 'post', '/content-types', { name: 'Recipes', slug: 'recipe', settings: { builder: false } });
  for (const title of ['Soup', 'Bread']) {
    const { entry } = await send(page, 'post', '/entries', { type: 'recipe', title });
    await send(page, 'post', `/entries/${entry.id}/publish`);
  }

  const heading = { level: 3, text: 'Name', dynamicBindings: { text: { field: 'item.title', fallback: '' } } };
  const { page: list } = await send(page, 'post', '/pages', {
    title: 'All recipes', slug: 'all-recipes', published: true,
    contentJson: {
      ROOT: node('Container', {}, null, ['loop']),
      loop: node('QueryLoop', { source: 'type', type: 'recipe', sortBy: 'title', sortOrder: 'asc' }, 'ROOT', ['name']),
      name: node('Heading', heading, 'loop'),
    },
  });

  const html = await (await page.request.get(`${SITE}/all-recipes`)).text();
  expect(html.indexOf('Bread')).toBeGreaterThan(-1);
  expect(html.indexOf('Soup')).toBeGreaterThan(html.indexOf('Bread'));

  await page.goto(`/pp-admin/pages/${list.id}/edit`);
  const items = page.locator('.pp-loop-item');
  await expect(items).toHaveCount(2);
  await expect(items.first().getByRole('heading')).toContainText('Bread');
  await expect(items.nth(1).getByRole('heading')).toContainText('Soup');

  await page.goto('/pp-admin/templates');
  await page.getByRole('button', { name: 'Create Template', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Recipe page');
  await dialog.getByRole('combobox', { name: 'Template Type' }).click();
  await page.getByRole('option', { name: 'Single entry' }).click();
  await dialog.getByRole('button', { name: 'Add rule' }).first().click();
  await dialog.getByLabel('Use for: kind of rule').selectOption('type');
  await dialog.getByLabel('Use for: content type').selectOption('recipe');
  await dialog.getByLabel('Activate immediately').check();
  await dialog.getByRole('button', { name: 'Create Template' }).click();
  await expect(page.getByText('Template created')).toBeVisible();

  await page.getByLabel('Show templates for').selectOption({ label: 'Recipes: Soup' });
  await expect(page.getByText('Recipe page (Applies to the content type)')).toBeVisible();
});
