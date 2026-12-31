// Menus in a real browser: made in the admin, shown on the site, and used with the keyboard on a phone

import AxeBuilder from '@axe-core/playwright';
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
  isCanvas: ['Container', 'Offcanvas'].includes(type), displayName: type, custom: {}, hidden: false,
});

/** No serious or critical finding in the menus and dialogs of the page */
async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).include('[data-pp-nav]').include('[data-pp-offcanvas]').analyze();
  expect(violations.filter((one) => one.impact === 'serious' || one.impact === 'critical')).toEqual([]);
}

test('a menu is made in the admin and works on the site, also with the keyboard on a phone', async ({ page, browser }) => {
  await send(page, 'post', '/pages', { title: 'About menu', slug: 'about-menu', published: true });

  await page.goto('/pp-admin/menus');
  await page.getByLabel('New menu').fill('Header');
  await page.getByRole('button', { name: 'Create menu' }).click();
  await page.getByLabel('Search pages and content').fill('About menu');
  await page.getByRole('button', { name: 'Add About menu' }).click();
  await page.getByLabel('Link label').fill('Elsewhere');
  await page.getByLabel('Link address').fill('https://example.test/');
  await page.getByRole('button', { name: 'Add link' }).click();
  await page.getByRole('button', { name: 'Move in a level: Elsewhere' }).click();
  await page.getByRole('button', { name: 'Save menu' }).click();
  await expect(page.getByText('Menu saved')).toBeVisible();

  // Drag the sub entry above its parent, back to the top level
  const entries = page.getByRole('list', { name: 'Entries of the menu' });
  await entries.getByText('Elsewhere').dragTo(entries.getByText('About menu'), { targetPosition: { x: 5, y: 1 } });
  await expect(entries.getByRole('listitem').first()).toContainText('Elsewhere');
  await page.getByRole('button', { name: 'Move down: Elsewhere' }).click();
  await page.getByRole('button', { name: 'Move in a level: Elsewhere' }).click();
  await page.getByRole('button', { name: 'Save menu' }).click();
  await expect(page.getByText('Menu saved').last()).toBeVisible();

  const { menus } = (await (await page.request.get(`${API}/menus`)).json()).data;
  const menu = menus.find((one: { name: string }) => one.name === 'Header').id;
  const { page: shown } = await send(page, 'post', '/pages', {
    title: 'Menu page', slug: 'menu-page', published: true,
    contentJson: {
      ROOT: node('Container', {}, null, ['nav', 'canvas']),
      nav: node('NavMenu', { menu, mobileFrom: 'mobile' }, 'ROOT'),
      canvas: node('Offcanvas', { buttonLabel: 'Filters' }, 'ROOT', ['text']),
      text: node('Text', { text: 'Inside the panel', htmlContent: '<p>Inside the panel</p>' }, 'canvas'),
    },
  });
  const { menu: stored } = (await (await page.request.get(`${API}/menus/${menu}`)).json()).data;
  await send(page, 'put', `/menus/${menu}`, {
    name: 'Header',
    items: [...stored.items, { type: 'page', targetId: shown.id }],
  });

  // The canvas shows the entries of the menu
  await page.goto(`/pp-admin/pages/${shown.id}/edit`);
  await expect(page.locator('[data-pp-nav]').getByRole('link', { name: 'About menu' })).toBeVisible();

  // Without JavaScript every link is there
  const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 400, height: 800 } });
  const bare = await plain.newPage();
  await bare.goto(`${SITE}/menu-page`);
  await expect(bare.getByText('Inside the panel')).toBeVisible();
  for (const name of ['About menu', 'Elsewhere', 'Menu page']) {
    await expect(bare.getByRole('link', { name })).toBeVisible();
  }
  await plain.close();

  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const site = await context.newPage();
  await site.goto(`${SITE}/menu-page`);
  await expect(site.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(site.locator('[aria-current="page"]')).toHaveText('Menu page');

  // Wide: the submenu opens with its button and closes with Escape
  const sub = site.getByRole('button', { name: 'Submenu of About menu' });
  const elsewhere = site.getByRole('link', { name: 'Elsewhere' });
  await expect(elsewhere).toBeHidden();
  await sub.focus();
  await site.keyboard.press('Enter');
  await expect(sub).toHaveAttribute('aria-expanded', 'true');
  await expect(elsewhere).toBeVisible();
  await site.keyboard.press('Escape');
  await expect(elsewhere).toBeHidden();
  await expect(sub).toBeFocused();
  await axe(site);

  // A phone, only with the keyboard
  await site.setViewportSize({ width: 400, height: 800 });
  const toggle = site.getByRole('button', { name: 'Menu', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(site.getByRole('link', { name: 'About menu' })).toBeHidden();
  await axe(site);
  await toggle.focus();
  await site.keyboard.press('Enter');
  const dialog = site.getByRole('dialog', { name: 'Menu' });
  await expect(dialog).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(site.locator('html')).toHaveCSS('overflow', 'hidden');
  await axe(site);

  // The focus stays inside
  await site.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('link', { name: 'Menu page' })).toBeFocused();
  await site.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await site.keyboard.press('Tab');
  await site.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Submenu of About menu' })).toBeFocused();
  await site.keyboard.press('Enter');
  await expect(dialog.getByRole('link', { name: 'Elsewhere' })).toBeVisible();

  // Escape closes the submenu first, then the panel
  await site.keyboard.press('Escape');
  await site.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(site.locator('html')).not.toHaveCSS('overflow', 'hidden');

  // The free area slides in the same way
  const filters = site.getByRole('button', { name: 'Filters' });
  await expect(site.getByText('Inside the panel')).toBeHidden();
  await filters.focus();
  await site.keyboard.press('Enter');
  const panel = site.getByRole('dialog', { name: 'Filters' });
  await expect(panel.getByText('Inside the panel')).toBeVisible();
  await axe(site);
  await site.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(filters).toBeFocused();
  await context.close();

});
