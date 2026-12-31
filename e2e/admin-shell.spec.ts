// The frame of the admin in a real browser: widths, accessibility, keyboard and permissions

import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const API = '/pp-admin/api';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };
const VIEWER = { username: 'e2e-viewer', email: 'viewer@example.test', password: 'Test-Password-1' };

/** Every page inside the frame, with its heading and its name in the command palette */
const PAGES = [
  { path: 'dashboard', heading: /Welcome back/, entry: 'Home' },
  { path: 'pages', heading: 'Pages', entry: 'Pages' },
  { path: 'posts', heading: 'Posts', entry: 'Posts' },
  { path: 'types', heading: 'Content types', entry: 'Content types' },
  { path: 'media', heading: 'Media Library', entry: 'Media' },
  { path: 'redirects', heading: 'Redirects', entry: 'Redirects' },
  { path: 'trash', heading: 'Trash', entry: 'Trash' },
  { path: 'templates', heading: 'Templates', entry: 'Templates' },
  { path: 'settings', heading: 'Settings', entry: 'Settings' },
  { path: 'users', heading: 'Users', entry: 'Users' },
  { path: 'roles', heading: 'Roles', entry: 'Roles' },
  { path: 'activity-logs', heading: 'Activity Logs', entry: 'Activity' },
  { path: 'profile', heading: 'Profile', entry: 'Profile' },
];

async function signIn(page: Page, user = USER) {
  const login = await page.request.post(`${API}/auth/login`, { data: { identifier: user.username, password: user.password } });
  expect(login.ok()).toBe(true);
}

async function open(page: Page, path: string, heading: string | RegExp) {
  await page.goto(`/pp-admin/${path}`);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await signIn(page);
});

for (const width of [390, 768, 1440]) {
  test(`no page scrolls sideways at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const { path, heading } of PAGES) {
      await open(page, path, heading);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds no serious problem in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('pagepress-theme', value), theme);
    const serious = async (name: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      return violations
        .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
        .map((violation) => `${name}: ${violation.id} ${violation.nodes.map((node) => node.target.join(' ')).slice(0, 3).join(' | ')}`);
    };
    const found: string[] = [];
    for (const { path, heading } of PAGES) {
      await open(page, path, heading);
      found.push(...await serious(path));
    }
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    found.push(...await serious('search'));

    await page.request.post(`${API}/auth/logout`);
    await open(page, 'login', 'PagePress');
    found.push(...await serious('login'));
    expect(found).toEqual([]);
  });
}

test('every page opens with the keyboard, through the menu and through Ctrl+K', async ({ page }) => {
  await open(page, 'dashboard', /Welcome back/);
  await expect(page).toHaveTitle(/Welcome back.*PagePress/);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();

  const menu = page.getByRole('navigation', { name: 'Main' });
  // The profile is in the user menu, not in the navigation
  for (const { entry, heading } of PAGES.filter((p) => p.entry !== 'Profile').reverse()) {
    await menu.getByRole('link', { name: entry, exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeFocused();
  }

  for (const { entry, heading } of PAGES) {
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox', { name: 'Search' });
    await expect(input).toBeFocused();
    await input.fill(entry);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test('the slide-in menu and the New menu work on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, 'dashboard', /Welcome back/);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Users' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New page' }).click();
  await expect(page.getByRole('dialog', { name: 'Create New Page' })).toBeVisible();
});

test('a viewer sees only what is allowed, also in Ctrl+K', async ({ page }) => {
  await page.request.post(`${API}/users`, { data: { ...VIEWER, role: 'viewer' } });
  await page.request.post(`${API}/auth/logout`);
  await signIn(page, VIEWER);
  await open(page, 'dashboard', /Welcome back/);

  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Pages' })).toBeVisible();
  for (const name of ['Users', 'Roles', 'Activity']) {
    await expect(menu.getByRole('link', { name, exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveCount(0);

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog');
  await expect(palette.getByRole('option', { name: 'Pages' })).toBeVisible();
  for (const name of ['Users', 'Roles', 'Activity', 'New page', 'Upload media', 'New user']) {
    await expect(palette.getByRole('option', { name, exact: true })).toHaveCount(0);
  }
  await page.getByRole('combobox', { name: 'Search' }).fill(USER.username);
  await expect(palette.getByText('Nothing found')).toBeVisible();
});
