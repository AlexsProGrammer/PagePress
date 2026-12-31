// Addresses of pages and posts, redirects, the 404 page, the homepage rules and the SEO output

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { createTestApp, createUser, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { notFoundPaths, pageSettings, pages, redirects } from '../lib/schema.js';

const API = '/pp-admin/api';

let app: FastifyInstance;
let session: TestSession;

beforeAll(async () => {
  app = await createTestApp();
  session = await loginAs(app, 'admin');
  // Only the test's own pages: the first setup creates a homepage that would take part in the sitemap
  await db.delete(redirects);
  await db.delete(notFoundPaths);
  // Absolute addresses are needed for the sitemap and the structured data
  const siteUrl = await api('PUT', '/settings', { siteUrl: 'https://site.example' });
  expect(siteUrl.statusCode, siteUrl.body).toBe(200);
});

afterAll(async () => {
  await app.close();
});

/** Call the admin API as the logged-in admin */
function api(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) {
  return app.inject({ method, url: `${API}${url}`, cookies: session.cookies, payload: payload as object | undefined });
}

/** Create a page through the API and return its id. Pages are published unless `published` says otherwise */
async function makePage({ type, ...body }: Record<string, unknown>): Promise<string> {
  // Posts are entries of the content type `post`
  if (type === 'post') {
    const created = await api('POST', '/entries', { type, published: true, ...body });
    expect(created.statusCode, created.body).toBe(201);
    return created.json().data.entry.id as string;
  }
  const response = await api('POST', '/pages', { published: true, ...body });
  expect(response.statusCode, response.body).toBe(201);
  return response.json().data.page.id as string;
}

describe('listing pages', () => {
  it('filters drafts and published pages apart, and refuses other values', async () => {
    const live = await makePage({ title: 'Live list', slug: 'live-list' });
    const draft = await makePage({ title: 'Draft list', slug: 'draft-list', published: false });

    const drafts = await api('GET', '/pages?published=false&search=list');
    expect(drafts.json().data.pages.map((p: { id: string }) => p.id)).toEqual([draft]);

    const published = await api('GET', '/pages?published=true&search=list');
    expect(published.json().data.pages.map((p: { id: string }) => p.id)).toEqual([live]);

    expect((await api('GET', '/pages?published=0')).statusCode).toBe(400);
  });

  it('answers without page content, and keeps the answer small for 100 large pages', async () => {
    const admin = await createUser('admin');
    const big = 'x'.repeat(5000);
    await db.insert(pages).values(Array.from({ length: 100 }, (_, index) => ({
      id: randomUUID(),
      title: `Large ${index}`,
      slug: `large-${index}`,
      contentJson: { ROOT: { type: { resolvedName: 'Text' }, props: { text: big }, nodes: [], linkedNodes: {}, parent: null } },
      published: false,
      type: 'page' as const,
      authorId: admin.id,
    })));

    const response = await api('GET', '/pages?search=Large&limit=100');
    expect(response.statusCode).toBe(200);
    expect(response.body.length).toBeLessThan(100_000);
    const list = response.json().data;
    expect(list.pages).toHaveLength(100);
    expect(list.pages[0]).not.toHaveProperty('contentJson');
    expect(list.pagination.total).toBe(100);
    expect(list.pagination.totalPages).toBe(1);
  });
});

describe('addresses', () => {
  it('sends an old address straight to the newest one through a chain of renames', async () => {
    const id = await makePage({ title: 'Chain', slug: 'chain-a' });

    for (const slug of ['chain-b', 'chain-c']) {
      const renamed = await api('PUT', `/pages/${id}`, { slug });
      expect(renamed.statusCode, renamed.body).toBe(200);
    }

    const old = await app.inject({ url: '/chain-a' });
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toBe('/chain-c');

    const middle = await app.inject({ url: '/chain-b' });
    expect(middle.headers.location).toBe('/chain-c');
    expect((await app.inject({ url: '/chain-c' })).statusCode).toBe(200);
  });

  it('moves the children with a renamed parent and redirects each of them', async () => {
    const parent = await makePage({ title: 'Services', slug: 'services' });
    await makePage({ title: 'Web design', slug: 'web-design', parentId: parent });
    expect((await app.inject({ url: '/services/web-design' })).statusCode).toBe(200);

    const renamed = await api('PUT', `/pages/${parent}`, { slug: 'offers' });
    expect(renamed.statusCode, renamed.body).toBe(200);

    const old = await app.inject({ url: '/services/web-design' });
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toBe('/offers/web-design');
    expect((await app.inject({ url: '/offers/web-design' })).statusCode).toBe(200);
  });

  it('refuses a parent that is below the page itself, and a page with sub-pages that is deleted or changed', async () => {
    const top = await makePage({ title: 'Top', slug: 'top-level' });
    const middle = await makePage({ title: 'Middle', slug: 'middle-level', parentId: top });

    expect((await api('PUT', `/pages/${top}`, { parentId: middle })).statusCode).toBe(400);
    expect((await api('PUT', `/pages/${top}`, { parentId: top })).statusCode).toBe(400);
    expect((await api('DELETE', `/pages/${top}`)).statusCode).toBe(409);
    expect((await api('PUT', `/pages/${top}`, { type: 'post' })).statusCode).toBe(400);
  });

  it('gives a post the blog address and moves every post when the blog path changes', async () => {
    const post = await makePage({ title: 'Hello', slug: 'hello', type: 'post' });
    expect(post).toBeTruthy();

    const at = await app.inject({ url: '/blog/hello' });
    expect(at.statusCode).toBe(200);
    expect(at.body).toContain('"@type":"Article"');
    expect((await app.inject({ url: '/hello' })).statusCode).toBe(404);

    const moved = await api('PUT', '/settings', { blogBasePath: '/news' });
    expect(moved.statusCode, moved.body).toBe(200);
    expect((await app.inject({ url: '/blog/hello' })).headers.location).toBe('/news/hello');
    expect((await app.inject({ url: '/news/hello' })).statusCode).toBe(200);
    await api('PUT', '/settings', { blogBasePath: '/blog' });
  });

  it('refuses reserved addresses for pages and for the blog', async () => {
    for (const slug of ['api', 'uploads', 'pp-admin', 'fonts']) {
      const response = await api('POST', '/pages', { title: slug, slug, published: false });
      expect(response.statusCode, slug).toBe(400);
    }
    expect((await api('PUT', '/settings', { blogBasePath: '/uploads' })).statusCode).toBe(400);
  });
});

describe('homepage and special addresses', () => {
  it('lets only a published page be the homepage, and never a post or a template', async () => {
    const draft = await makePage({ title: 'Draft home', slug: 'draft-home', published: false });
    expect((await api('PUT', `/pages/${draft}`, { isHomepage: true })).statusCode).toBe(400);
    expect((await api('POST', '/pages', { title: 'Not yet', isHomepage: true })).statusCode).toBe(400);

    const post = await makePage({ title: 'Post home', slug: 'post-home', type: 'post' });
    // A post is an entry, not a page
    expect((await api('PUT', `/pages/${post}`, { isHomepage: true })).statusCode).toBe(404);
    expect((await api('POST', '/pages', { title: 'Template home', type: 'template', isHomepage: true, published: true })).statusCode).toBe(400);
  });

  it('keeps the homepage published', async () => {
    const home = await makePage({ title: 'Home test', slug: 'home-test', isHomepage: true });
    const response = await api('PUT', `/pages/${home}`, { published: false });
    expect(response.statusCode).toBe(400);
    expect((await app.inject({ url: '/' })).body).toContain('Home test');
  });

  it('sends /home to / and a trailing slash to the address without it', async () => {
    await makePage({ title: 'Slashes', slug: 'slashes' });
    const home = await app.inject({ url: '/home' });
    expect(home.statusCode).toBe(301);
    expect(home.headers.location).toBe('/');

    const slash = await app.inject({ url: '/slashes/?ref=1' });
    expect(slash.statusCode).toBe(301);
    expect(slash.headers.location).toBe('/slashes?ref=1');
  });

  it('answers an address that does not exist with the HTML 404 page, and JSON only under the admin API', async () => {
    const missing = await app.inject({ url: '/does/not/exist' });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers['content-type']).toContain('text/html');
    expect(missing.body).toContain('404');

    const api404 = await app.inject({ url: `${API}/does-not-exist` });
    expect(api404.statusCode).toBe(404);
    expect(api404.headers['content-type']).toContain('application/json');
  });

  it('counts the missing addresses that visitors ask for', async () => {
    await app.inject({ url: '/often-missing' });
    await app.inject({ url: '/often-missing' });
    const [row] = await db.select().from(notFoundPaths).where(eq(notFoundPaths.path, '/often-missing'));
    expect(row?.hits).toBe(2);

    const list = await api('GET', '/redirects/not-found');
    expect(list.json().data.paths[0]).toMatchObject({ path: '/often-missing', hits: 2 });
  });
});

describe('redirects', () => {
  it('stores a redirect that the admin makes, counts its hits and refuses loops and live addresses', async () => {
    const created = await api('POST', '/redirects', { fromPath: '/old-offer', toPath: '/offers/web-design' });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().data.redirect.id;

    const hit = await app.inject({ url: '/old-offer?utm=x' });
    expect(hit.statusCode).toBe(301);
    expect(hit.headers.location).toBe('/offers/web-design?utm=x');
    const [row] = await db.select().from(redirects).where(eq(redirects.id, id));
    expect(row?.hits).toBe(1);

    expect((await api('POST', '/redirects', { fromPath: '/offers/web-design', toPath: '/old-offer' })).statusCode).toBe(409);
    expect((await api('POST', '/redirects', { fromPath: '/a-new', toPath: '/a-new' })).statusCode).toBe(400);
    expect((await api('POST', '/redirects', { fromPath: '/api', toPath: '/' })).statusCode).toBe(400);
    expect((await api('POST', '/redirects', { fromPath: '/loop-a', toPath: '/loop-b' })).statusCode).toBe(201);
    expect((await api('POST', '/redirects', { fromPath: '/loop-b', toPath: '/loop-a' })).statusCode).toBe(400);

    expect((await api('DELETE', `/redirects/${id}`)).statusCode).toBe(200);
    expect((await app.inject({ url: '/old-offer' })).statusCode).toBe(404);
  });

  it('does not keep a redirect that points at an address a page has taken', async () => {
    await makePage({ title: 'Taker', slug: 'taker' });
    await api('POST', '/redirects', { fromPath: '/was-free', toPath: '/taker' });
    // A page moves onto the old address: the redirect from it must go, or the page would never be reached
    const id = await makePage({ title: 'Mover', slug: 'mover' });
    await api('PUT', `/pages/${id}`, { slug: 'was-free' });
    expect((await app.inject({ url: '/was-free' })).statusCode).toBe(200);
    const left = await db.select().from(redirects).where(eq(redirects.fromPath, '/was-free'));
    expect(left).toEqual([]);
  });
});

describe('publishing on a redirected address', () => {
  it('serves a page that goes live through its own publish route, not the redirect', async () => {
    await makePage({ title: 'Target live', slug: 'target-live' });
    expect((await api('POST', '/redirects', { fromPath: '/later-page', toPath: '/target-live' })).statusCode).toBe(201);

    const id = await makePage({ title: 'Later', slug: 'later-page', published: false });
    expect((await app.inject({ url: '/later-page' })).statusCode).toBe(301);

    const published = await api('POST', `/pages/${id}/publish`, {});
    expect(published.statusCode, published.body).toBe(200);
    expect((await app.inject({ url: '/later-page' })).statusCode).toBe(200);
  });
});

describe('search engines', () => {
  it('escapes the JSON-LD so that no text can end the script early', async () => {
    const parent = await makePage({ title: 'Parent </script><script>alert(1)</script>', slug: 'escape-parent' });
    await makePage({ title: 'Child', slug: 'escape-child', parentId: parent });
    const response = await app.inject({ url: '/escape-parent/escape-child' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('"@type":"BreadcrumbList"');
    expect(response.body).not.toContain('</script><script>alert(1)');
    expect(response.body).toContain('\\u003c/script>');
  });

  it('gives the canonical, Open Graph and Twitter data of the page its address', async () => {
    await makePage({ title: 'Canon', slug: 'canon' });
    const body = (await app.inject({ url: '/canon' })).body;
    expect(body).toContain('<link rel="canonical" href="https://site.example/canon" />');
    expect(body).toContain('<meta property="og:url" content="https://site.example/canon" />');
    expect(body).toContain('<meta name="twitter:title" content="Canon" />');
  });

  it('leaves out pages marked noindex from the sitemap, and lists posts by their address', async () => {
    const hidden = await makePage({ title: 'Hidden', slug: 'hidden-page' });
    await db.insert(pageSettings).values({ pageId: hidden, settings: { seo: { noIndex: true } } });
    await makePage({ title: 'Visible', slug: 'visible-page' });

    const sitemap = (await app.inject({ url: '/sitemap.xml' })).body;
    expect(sitemap).toContain('<loc>https://site.example/visible-page</loc>');
    expect(sitemap).not.toContain('hidden-page');
    expect(sitemap).toContain('<loc>https://site.example/blog/hello</loc>');
  });
});
