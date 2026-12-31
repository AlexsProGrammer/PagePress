// Several languages: addresses with a prefix, translations as drafts, hreflang, the language switch,
// fallback to the main language, and a site with one language that stays as it was

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { hooks } from '../lib/hooks.js';
import { createTestApp, loginAs, type TestSession } from './helpers.js';

let app: FastifyInstance;
let owner: TestSession;
let viewer: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  owner = await loginAs(app, 'super_admin');
  viewer = await loginAs(app, 'viewer');
});

afterAll(async () => {
  hooks.removeOwner('language-test');
  await app.close();
});

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
const call = (method: Method, url: string, payload?: object, session = owner) =>
  app.inject({ method, url: `/pp-admin/api${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });

async function ok(method: Method, url: string, payload?: object) {
  const response = await call(method, url, payload);
  expect(response.statusCode, response.body).toBeLessThan(300);
  return response.json().data;
}

const node = (type: string, props: object, parent: string | null, nodes: string[] = []) => ({
  type: { resolvedName: type }, props, parent, nodes, linkedNodes: {}, isCanvas: nodes.length > 0, displayName: type, custom: {}, hidden: false,
});

const tree = (heading: string, tag = 'h1') => ({
  ROOT: node('Container', {}, null, ['h', 'l']),
  h: node('Heading', { text: heading, html: heading, level: tag }, 'ROOT'),
  l: node('LanguageSwitcher', {}, 'ROOT'),
});

const visit = (url: string) => app.inject({ url });
const translate = async (kind: string, id: string, locale: string) =>
  (await ok('POST', `/translations/${kind}/${id}`, { locale })).id as string;

describe('a site with several languages', () => {
  let about: string;
  let home: string;
  let aboutEn: string;
  let before: string;

  beforeAll(async () => {
    await ok('PUT', '/settings', { siteUrl: 'https://acme.example', language: 'de' });
    home = (await ok('POST', '/pages', { title: 'Start', slug: 'start', published: true, isHomepage: true, contentJson: tree('Willkommen') })).page.id;
    about = (await ok('POST', '/pages', { title: 'Über uns', slug: 'ueber-uns', published: true, contentJson: tree('Über uns') })).page.id;
    before = (await visit('/ueber-uns')).body;
  });

  it('keeps addresses and HTML of a site with one language, and has no addresses with a prefix', async () => {
    expect(before).toContain('<html lang="de">');
    expect(before).not.toContain('hreflang');
    expect((await visit('/en/ueber-uns')).statusCode).toBe(404);
    expect((await visit('/en')).statusCode).toBe(404);

    await ok('PUT', '/settings', { languages: ['en'] });
    const after = (await visit('/ueber-uns')).body;
    expect((await visit('/ueber-uns')).statusCode).toBe(200);
    // With only one published version there is nothing to point to
    expect(after).not.toContain('rel="alternate" hreflang');
  });

  it('refuses a language whose code is the address of a page', async () => {
    const id = (await ok('POST', '/pages', { title: 'French', slug: 'fr', published: false })).page.id;
    const response = await call('PUT', '/settings', { languages: ['en', 'fr'] });
    expect(response.statusCode, response.body).toBe(400);
    await ok('DELETE', `/pages/${id}`);
    expect((await call('POST', '/pages', { title: 'English', slug: 'en' })).statusCode).toBe(400);
  });

  it('translates a page as a draft that keeps the design', async () => {
    aboutEn = await translate('page', about, 'en');
    const { page } = await ok('GET', `/pages/${aboutEn}`);
    expect(page).toMatchObject({ slug: 'ueber-uns', path: '/en/ueber-uns', published: false });
    expect(page.contentJson.h.props).toMatchObject({ text: 'Über uns', level: 'h1' });
    expect((await visit('/en/ueber-uns')).statusCode).toBe(404);
    expect((await call('POST', `/translations/page/${about}`, { locale: 'en' })).statusCode).toBe(409);
    expect((await call('POST', `/translations/page/${about}`, { locale: 'it' })).statusCode).toBe(400);
    // Nothing points to a draft
    expect((await visit('/ueber-uns')).body).not.toContain('hreflang="en" href');
  });

  it('points both ways with hreflang once the translation is live, and names x-default', async () => {
    await ok('PUT', `/pages/${aboutEn}`, { title: 'About us', slug: 'about-us', published: true });
    const german = (await visit('/ueber-uns')).body;
    const english = await visit('/en/about-us');
    expect(english.statusCode).toBe(200);
    expect(english.body).toContain('<html lang="en">');
    for (const body of [german, english.body]) {
      expect(body).toContain('<link rel="alternate" hreflang="de" href="https://acme.example/ueber-uns" />');
      expect(body).toContain('<link rel="alternate" hreflang="en" href="https://acme.example/en/about-us" />');
      expect(body).toContain('<link rel="alternate" hreflang="x-default" href="https://acme.example/ueber-uns" />');
    }
    expect(english.body).toContain('<link rel="canonical" href="https://acme.example/en/about-us" />');
    // The language switch leads to the same page
    expect(english.body).toContain('href="/ueber-uns"');
    expect(german).toContain('href="/en/about-us"');
  });

  it('leaves the English page alone when the German design changes', async () => {
    const english = (await visit('/en/about-us')).body;
    const { page } = await ok('GET', `/pages/${about}`);
    await ok('PUT', `/pages/${about}/draft`, { contentJson: tree('Neu gestaltet', 'h3'), baseVersion: page.version });
    await ok('POST', `/pages/${about}/publish`, {});
    expect((await visit('/ueber-uns')).body).toContain('Neu gestaltet');
    expect((await visit('/en/about-us')).body).not.toContain('Neu gestaltet');
    expect((await visit('/en/about-us')).body.match(/<main>[\s\S]*<\/main>/)![0])
      .toBe(english.match(/<main>[\s\S]*<\/main>/)![0]);

    const { translations } = await ok('GET', `/translations/page/${about}`);
    expect(translations.find((one: { locale: string }) => one.locale === 'en')).toMatchObject({ id: aboutEn, outdated: true });
    await ok('POST', `/translations/page/${aboutEn}/up-to-date`);
    expect((await ok('GET', `/translations/page/${aboutEn}`)).translations[1].outdated).toBe(false);
  });

  it('gives the translation of the homepage the address of the language', async () => {
    const homeEn = await translate('page', home, 'en');
    expect((await ok('GET', `/pages/${homeEn}`)).page.path).toBe('/en');
    await ok('PUT', `/pages/${homeEn}`, { published: true });
    const response = await visit('/en');
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('<link rel="canonical" href="https://acme.example/en" />');
    expect((await visit('/')).body).toContain('hreflang="en" href="https://acme.example/en"');
  });

  it('hides a missing translation, or shows the main language', async () => {
    await ok('POST', '/pages', { title: 'Nur deutsch', slug: 'nur-deutsch', published: true, contentJson: tree('Nur deutsch') });
    expect((await visit('/en/nur-deutsch')).statusCode).toBe(404);
    await ok('PUT', '/settings', { missingTranslation: 'fallback' });
    const response = await visit('/en/nur-deutsch');
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('<html lang="en">');
    expect(response.body).toContain('<link rel="canonical" href="https://acme.example/nur-deutsch" />');
    await ok('PUT', '/settings', { missingTranslation: 'hide' });
  });

  it('has a sitemap per language', async () => {
    const main = (await visit('/sitemap.xml')).body;
    const english = (await visit('/en/sitemap.xml')).body;
    expect(main).toContain('https://acme.example/ueber-uns<');
    expect(main).not.toContain('/en/');
    expect(english).toContain('https://acme.example/en/about-us<');
    expect(english).not.toContain('ueber-uns');
    expect((await visit('/robots.txt')).body).toContain('https://acme.example/en/sitemap.xml');
  });

  it('keeps entries, lists and menus to their language', async () => {
    const post = (await ok('POST', '/entries', { type: 'post', title: 'Neuigkeit', slug: 'news', published: true })).entry.id;
    const postEn = await translate('entry', post, 'en');
    await ok('PUT', `/entries/${postEn}`, { title: 'News in English' });
    await ok('POST', `/entries/${postEn}/publish`, {});
    expect((await visit('/blog/news')).body).toContain('Neuigkeit');
    expect((await visit('/en/blog/news')).body).toContain('News in English');
    expect((await visit('/blog')).body).not.toContain('News in English');
    const list = (await visit('/en/blog')).body;
    expect(list).toContain('News in English');
    expect(list).not.toContain('Neuigkeit');

    const menu = (await ok('POST', '/menus', { name: 'Haupt' })).menu.id;
    await ok('PUT', `/menus/${menu}`, {
      name: 'Haupt',
      items: [{ type: 'page', label: '', targetId: about, url: '', newTab: false, cssClass: '', conditions: null, children: [] }],
    });
    const menuEn = await translate('menu', menu, 'en');
    expect((await ok('GET', `/menus/${menuEn}`)).menu.items[0].targetId).toBe(aboutEn);
    await ok('POST', '/pages', {
      title: 'Mit Menü', slug: 'menue', published: true,
      contentJson: { ROOT: node('Container', {}, null, ['n']), n: node('NavMenu', { menu }, 'ROOT') },
    });
    await ok('PUT', '/settings', { missingTranslation: 'fallback' });
    expect((await visit('/en/menue')).body).toContain('href="/en/about-us"');
    expect((await visit('/menue')).body).toContain('href="/ueber-uns"');
  });

  it('writes its own texts in the language of the page', async () => {
    await ok('PUT', '/settings', { language: 'en', languages: ['de'] });
    const response = await visit('/de/gibt-es-nicht');
    expect(response.statusCode).toBe(404);
    expect(response.body).toContain('Die gesuchte Seite gibt es nicht.');
    expect((await visit('/does-not-exist')).body).toContain('The page you&#x27;re looking for'.replace('&#x27;', "'"));
  });

  it('sends the texts of a new translation to a translation service', async () => {
    hooks.filters.on('content.translate', (texts) => texts.map((text) => `[de] ${text}`), { owner: 'language-test' });
    const id = (await ok('POST', '/pages', { title: 'Offer', slug: 'offer', contentJson: tree('Offer') })).page.id;
    const made = await translate('page', id, 'de');
    const { page } = await ok('GET', `/pages/${made}`);
    expect(page.title).toBe('[de] Offer');
    expect(page.contentJson.h.props.text).toBe('[de] Offer');
    hooks.removeOwner('language-test');
  });

  it('refuses a viewer', async () => {
    expect((await call('POST', `/translations/page/${about}`, { locale: 'de' }, viewer)).statusCode).toBe(403);
    expect((await call('GET', `/translations/page/${about}`, undefined, viewer)).statusCode).toBe(200);
  });
});

describe('the language of the admin', () => {
  it('is stored per user, and only languages the admin knows', async () => {
    expect((await call('GET', '/auth/me')).json().data.user.adminLanguage).toBeNull();
    expect((await call('PUT', '/auth/profile', { adminLanguage: 'xx' })).statusCode).toBe(400);
    expect((await call('PUT', '/auth/profile', { adminLanguage: 'de' }, viewer)).statusCode).toBe(200);
    expect((await call('GET', '/auth/me', undefined, viewer)).json().data.user.adminLanguage).toBe('de');
    expect((await call('GET', '/auth/me')).json().data.user.adminLanguage).toBeNull();
  });
});
