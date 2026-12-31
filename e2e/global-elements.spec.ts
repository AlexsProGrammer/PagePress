// Global elements in a real browser: made on one page, inserted on another, edited once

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

test('a global element is edited once and changes on both pages', async ({ page }) => {
  const stamp = Date.now();
  const first = await createPage(page, `global-a-${stamp}`, {
    ROOT: node('Container', null, { padding: 24 }, ['sec']),
    sec: node('Section', 'ROOT', {}, ['head']),
    head: node('Heading', 'sec', { text: 'Before', htmlContent: 'Before', level: 2 }),
  });
  const second = await createPage(page, `global-b-${stamp}`, { ROOT: node('Container', null, { padding: 24 }) });

  // Make the section global
  await page.goto(`/pp-admin/pages/${first}/edit`);
  await expect(canvas(page).locator('h2')).toBeVisible();
  await canvas(page).locator('section').click({ position: { x: 5, y: 5 } });
  await canvas(page).locator('section').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.getByRole('menuitem', { name: 'Make Global' }).click();
  await expect(canvas(page).getByText('🌐 Section')).toBeVisible();
  await expect(canvas(page).locator('h2')).toHaveText('Before');
  await expect(status(page)).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(status(page)).toHaveText('Published');

  // Insert it on the second page
  await page.goto(`/pp-admin/pages/${second}/edit`);
  await page.getByRole('navigation', { name: 'Builder panels' }).getByRole('button', { name: 'Templates' }).click();
  await page.getByRole('button', { name: '🌐 Section' }).first().click();
  await expect(canvas(page).locator('h2')).toHaveText('Before');
  await expect(status(page)).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(status(page)).toHaveText('Published');

  // Open the element by double-click and change it
  await canvas(page).locator('h2').dblclick({ force: true });
  await expect(page).toHaveURL(/\/global-elements\/.+\/edit$/);
  await expect(page.getByText('You are editing a global element.')).toBeVisible();
  await canvas(page).locator('h2').dblclick();
  await expect(canvas(page).locator('.ProseMirror')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('After');
  await expect(status(page)).toHaveText('Unpublished changes', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(status(page)).toHaveText('Published');

  for (const slug of [`global-a-${stamp}`, `global-b-${stamp}`]) {
    const html = await (await page.request.get(`http://localhost:3100/${slug}`)).text();
    expect(html).toContain('After');
    expect(html).not.toContain('>Before<');
  }

  // The list counts both uses
  await page.goto('/pp-admin/templates');
  await page.getByRole('tab', { name: 'Global Elements' }).click();
  await expect(page.getByRole('row', { name: /Section/ }).first().getByRole('cell').nth(1)).toHaveText('2');
});

test('a section template is previewed, and inserted with everything in it', async ({ page }) => {
  const name = `Section ${Date.now()}`;
  const contentJson = {
    rootId: 'sec',
    nodes: {
      sec: node('Section', null, {}, ['head']),
      head: node('Heading', 'sec', { text: 'From a template', htmlContent: 'From a template', level: 2 }),
    },
  };
  expect((await page.request.post(`${API}/section-templates`, { data: { name, contentJson } })).status()).toBe(201);
  const target = await createPage(page, `template-${Date.now()}`, { ROOT: node('Container', null, { padding: 24 }) });

  await page.goto('/pp-admin/templates');
  await page.getByRole('tab', { name: 'Section Templates' }).click();
  await expect(page.frameLocator(`iframe[title="Preview of ${name}"]`).locator('h2')).toHaveText('From a template');

  await page.goto(`/pp-admin/pages/${target}/edit`);
  await page.getByRole('navigation', { name: 'Builder panels' }).getByRole('button', { name: 'Templates' }).click();
  await page.getByRole('button', { name }).click();
  await expect(canvas(page).locator('section h2')).toHaveText('From a template');
});
