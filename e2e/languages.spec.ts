// Several languages in a real browser: a page is translated in the admin and visited in both
// languages, and the admin is walked through in German

import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const API = '/pp-admin/api';
const SITE = 'http://localhost:3100';
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };
const LOCALES = 'apps/admin/src/i18n/locales/de';

test.beforeEach(async ({ page }) => {
  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } });
});

async function send(page: Page, method: 'post' | 'put' | 'delete', path: string, data?: object) {
  const response = await page.request[method](`${API}${path}`, data ? { data } : {});
  const body = await response.json();
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  return body.data;
}

/** The English texts that German words differently, without those with placeholders or that are also German words */
function englishTexts(): string[] {
  const entries = readdirSync(LOCALES).flatMap((file) => Object.entries(JSON.parse(readFileSync(`${LOCALES}/${file}`, 'utf8')) as Record<string, string>));
  const german = new Set(entries.map(([, text]) => text.trim()));
  // Not the titles that the setup gave the homepage and the content type, or the text a heading has by
  // itself: they are content of the site
  const content = new Set(['Home', 'Posts', 'Heading']);
  return entries.map(([english]) => english.trim()).filter((english) => !english.includes('{{') && !german.has(english) && !content.has(english));
}

const tree = (text: string) => ({
  ROOT: { type: { resolvedName: 'Container' }, props: {}, parent: null, nodes: ['h', 'l'], linkedNodes: {}, isCanvas: true, displayName: 'Container', custom: {}, hidden: false },
  h: { type: { resolvedName: 'Heading' }, props: { text, html: text, level: 'h1' }, parent: 'ROOT', nodes: [], linkedNodes: {}, isCanvas: false, displayName: 'Heading', custom: {}, hidden: false },
  l: { type: { resolvedName: 'LanguageSwitcher' }, props: {}, parent: 'ROOT', nodes: [], linkedNodes: {}, isCanvas: false, displayName: 'LanguageSwitcher', custom: {}, hidden: false },
});

test('a page is translated in the admin and visited in both languages', async ({ page }) => {
  await send(page, 'put', '/settings', { languages: ['fr'] });
  const { page: made } = await send(page, 'post', '/pages', { title: 'Two tongues', slug: 'two-tongues', published: true, contentJson: tree('Two tongues') });
  let copy = '';
  try {
    await page.goto('/pp-admin/pages');
    await page.getByRole('button', { name: 'Actions for Two tongues' }).click();
    await page.getByRole('menuitem', { name: 'Translations' }).click();
    await page.getByRole('button', { name: 'Translate into French' }).click();
    await expect(page.getByText('Translation created as a draft')).toBeVisible();

    const { translations } = (await (await page.request.get(`${API}/translations/page/${made.id}`)).json()).data;
    copy = translations.find((one: { locale: string }) => one.locale === 'fr').id;
    expect((await page.request.get(`${SITE}/fr/two-tongues`)).status()).toBe(404);
    await send(page, 'put', `/pages/${copy}`, { published: true });

    await page.goto(`${SITE}/two-tongues`);
    await page.getByRole('link', { name: 'Français' }).click();
    await expect(page).toHaveURL(`${SITE}/fr/two-tongues`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  } finally {
    for (const id of [copy, made.id].filter(Boolean)) await send(page, 'delete', `/pages/${id}`);
    await send(page, 'put', '/settings', { languages: [] });
  }
});

test('the admin in German has no English text left', async ({ page }) => {
  test.setTimeout(180_000);
  await send(page, 'put', '/auth/profile', { adminLanguage: 'de' });
  try {
    const english = new Set(englishTexts());
    const routes = [
      '', 'pages', 'content/post', 'media', 'redirects', 'forms', 'members', 'trash', 'content-types', 'templates',
      'menus', 'scripts', 'plugins', 'developers', 'transfer', 'settings', 'email', 'users', 'roles', 'activity', 'profile',
    ];
    const left: string[] = [];
    // And the builder, with an element selected
    const { page: made } = await send(page, 'post', '/pages', { title: 'Nur ein Test', slug: 'nur-ein-test', contentJson: tree('Nur ein Test') });
    for (const route of [...routes, `pages/${made.id}/edit`]) {
      await page.goto(`/pp-admin/${route}`);
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      if (route.endsWith('/edit')) await page.getByRole('heading', { level: 1, name: 'Nur ein Test' }).click();
      else await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const shown = await page.evaluate(() => {
        const texts: string[] = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node.textContent ?? '');
        for (const element of document.querySelectorAll('[aria-label], [placeholder], [title]')) {
          for (const name of ['aria-label', 'placeholder', 'title']) texts.push(element.getAttribute(name) ?? '');
        }
        return texts.map((text) => text.trim()).filter(Boolean);
      });
      left.push(...shown.filter((text) => english.has(text)).map((text) => `${route}: ${text}`));
    }
    await send(page, 'delete', `/pages/${made.id}`);
    expect([...new Set(left)]).toEqual([]);
  } finally {
    await send(page, 'put', '/auth/profile', { adminLanguage: 'en' });
  }
});
