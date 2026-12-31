// PagePress v0.0.38 - 2026-12-30
// Public Renderer Routes — serves rendered pages to end users, the sitemap and robots.txt

import { STARTER_IMAGES } from '../lib/starters/images.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHash } from 'crypto';
import { eq, and, isNull, sql, type SQL } from 'drizzle-orm';
import { extraLanguages, isReservedAddress, languageOf, languagePrefix, splitLanguage } from '@pagepress/types';
import { db } from '../lib/db.js';
import { entries as entryTable, notFoundPaths, pageSettings, pages, redirects, users } from '../lib/schema.js';
import { getEntry } from '../lib/entries.js';
import { entryRow, entryViewOf } from '../lib/entry-view.js';
import { findListing, listingAddresses, rssFeed } from '../lib/listings.js';
import { pageNumber } from '../lib/query-entries.js';
import { renderPage, render404, type RenderedPage } from '../lib/page-renderer.js';
import { getSettings, type StoredSettings } from '../lib/settings-service.js';
import { viewerOf } from '../lib/viewer.js';
import { getMemberSettings, memberOf } from '../lib/members.js';
import { entryAccessSql, entryVisible, pageAccessSql, allows, staffMay, typeIsPublic, typeReadable, PUBLIC, type Audience } from '../lib/access.js';
import { listTypes, getTypeById } from '../lib/content-types.js';
import { loadScripts, scriptFile, scriptVisitorOf, SCRIPT_FILES, testCookieIds } from '../lib/scripts.js';
import { env } from '../lib/env.js';
import { hooks } from '../lib/hooks.js';

/**
 * Whether an If-None-Match header names this ETag. Weak comparison, as browsers send it
 */
function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, '');
  return header.trim() === '*' || header.split(',').some((tag) => bare(tag) === bare(etag));
}

/**
 * A page. A page with the visitor's own data is never stored by a cache or the browser.
 * Any other page may be stored, but the browser must ask again, and gets a 304 when nothing changed
 */
export function sendPage(reply: FastifyReply, rendered: RenderedPage, status = 200) {
  if (rendered.personal) {
    reply.header('Cache-Control', 'private, no-store');
    return reply.status(status).type('text/html').send(rendered.html);
  }

  reply.header('Cache-Control', 'no-cache');
  if (status !== 200) return reply.status(status).type('text/html').send(rendered.html);

  const etag = `W/"${createHash('sha256').update(rendered.html).digest('base64url').slice(0, 27)}"`;
  reply.header('ETag', etag);
  if (etagMatches(reply.request.headers['if-none-match'], etag)) {
    return reply.status(304).send();
  }
  return reply.type('text/html').send(rendered.html);
}

/** The parameters of the address, the first value of each */
function paramsOf(request: FastifyRequest): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries((request.query ?? {}) as Record<string, unknown>).slice(0, 40)) {
    const first: unknown = Array.isArray(value) ? value[0] : value;
    if (typeof first === 'string') result[name] = first.slice(0, 300);
  }
  return result;
}

/** A page with a list: a page number past the last one does not exist */
function sendList(request: FastifyRequest, reply: FastifyReply, rendered: RenderedPage) {
  if (rendered.pagination && pageNumber(paramsOf(request)) > rendered.pagination.totalPages) return sendNotFound(request, reply);
  return sendPage(reply, rendered);
}

/** The columns a page is rendered from. Its settings and author come along, to save queries */
const PAGE_COLUMNS = {
  id: pages.id,
  title: pages.title,
  slug: pages.slug,
  path: pages.path,
  parentId: pages.parentId,
  contentJson: pages.contentJson,
  isHomepage: pages.isHomepage,
  type: pages.type,
  createdAt: pages.createdAt,
  publishedAt: pages.publishedAt,
  updatedAt: pages.updatedAt,
  authorId: pages.authorId,
  settings: pageSettings.settings,
  authorName: users.username,
  access: pages.access,
  locale: pages.locale,
  translationGroup: pages.translationGroup,
};

const pageQuery = () => db.select(PAGE_COLUMNS).from(pages)
  .leftJoin(pageSettings, eq(pageSettings.pageId, pages.id))
  .leftJoin(users, eq(users.id, pages.authorId));

/** A joined row without settings has none */
const withSettings = <T extends { settings: Record<string, unknown> | null }>(row: T) => ({ ...row, settings: row.settings ?? {} });

/** The address without its query string */
function pathOf(request: FastifyRequest): string {
  return request.url.split('?')[0] ?? '/';
}

/** Remember an address that was asked for and does not exist, so that the admin can see the common ones */
async function recordNotFound(request: FastifyRequest): Promise<void> {
  const path = pathOf(request);
  if (request.method !== 'GET' || path.length > 300 || isReservedAddress(path)) return;
  const now = new Date();
  await db
    .insert(notFoundPaths)
    .values({ path, hits: 1, lastHitAt: now })
    .onConflictDoUpdate({
      target: notFoundPaths.path,
      set: { hits: sql`${notFoundPaths.hits} + 1`, lastHitAt: now },
    });
}

/**
 * The answer for an address that does not exist. Under the admin API it is JSON, everywhere else the site's own 404 page
 */
export async function sendNotFound(request: FastifyRequest, reply: FastifyReply) {
  if (request.url.startsWith('/pp-admin/api/')) {
    return reply.status(404).send({ success: false, error: 'Route not found' });
  }
  try {
    await recordNotFound(request);
  } catch (error) {
    // Counting a 404 must never turn it into a 500
    request.log.warn({ err: error }, 'Could not record a 404');
  }
  const settings = await getSettings();
  const viewer = await viewerOf(request);
  const lang = languageOf(settings, splitLanguage(settings, pathOf(request)).locale);
  return sendPage(reply, await render404(settings, viewer, await scriptVisitorOf(request), await memberOf(request), lang), 404);
}

/** A redirect. Browsers keep 301s, so one is only sent when the address moved for good */
function redirectTo(reply: FastifyReply, status: number, location: string) {
  return reply.status(status).header('Location', location).send();
}

/** Who asks for this address */
async function visitorOf(request: FastifyRequest): Promise<Audience> {
  return { member: await memberOf(request), permissions: (await viewerOf(request))?.permissions ?? [] };
}

/** Content the visitor may not see: somebody who is not logged in is sent to the login and back again */
async function refuse(request: FastifyRequest, reply: FastifyReply, audience: Audience) {
  reply.header('Cache-Control', 'private, no-store');
  if (audience.member) return sendNotFound(request, reply);
  const { loginPath } = await getMemberSettings();
  return redirectTo(reply, 302, `${loginPath}?next=${encodeURIComponent(request.url)}`);
}

/** Protected content is never stored by a cache */
const guarded = (rendered: RenderedPage, restricted: boolean): RenderedPage =>
  (restricted ? { ...rendered, personal: true } : rendered);

/** Attributes that say a page must stay out of search results */
function isNoIndex(settings: Record<string, unknown> | null): boolean {
  const seo = settings?.seo as { noIndex?: unknown } | undefined;
  return seo?.noIndex === true;
}

/** Let the `route.request` filter answer instead of the site. Returns undefined when it does not */
async function intercept(request: FastifyRequest, reply: FastifyReply) {
  if (!hooks.filters.has('route.request')) return undefined;
  const url = request.url;
  const decision = await hooks.filters.apply('route.request', { type: 'continue' }, {
    path: pathOf(request),
    query: url.includes('?') ? url.slice(url.indexOf('?')) : '',
    viewer: await viewerOf(request),
  });
  if (decision.type === 'continue') return undefined;
  // The answer may depend on the visitor
  reply.header('Cache-Control', 'private, no-store');
  if (decision.type === 'redirect') return redirectTo(reply, decision.status, decision.location);
  if (decision.type === 'respond') return reply.status(decision.status).type('text/html').send(decision.html);
  return sendNotFound(request, reply);
}

/** The sitemap of one language */
async function sendSitemap(reply: FastifyReply, settings: StoredSettings, locale: string) {
  const baseUrl = settings.siteUrl ? settings.siteUrl.replace(/\/$/, '') : '';

  if (!baseUrl || !settings.allowIndexing) {
    return reply.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`
    );
  }

  const rows = await db
    .select({
      path: pages.path,
      isHomepage: pages.isHomepage,
      updatedAt: pages.updatedAt,
      publishedAt: pages.publishedAt,
      settings: pageSettings.settings,
    })
    .from(pages)
    .leftJoin(pageSettings, eq(pageSettings.pageId, pages.id))
    .where(and(eq(pages.published, true), eq(pages.type, 'page'), eq(pages.locale, locale), pageAccessSql(PUBLIC)));
  rows.push(...await db
    .select({
      path: entryTable.path,
      isHomepage: sql<boolean>`0`.mapWith(Boolean),
      updatedAt: entryTable.updatedAt,
      publishedAt: entryTable.publishedAt,
      settings: entryTable.settings,
    })
    .from(entryTable)
    .where(and(eq(entryTable.published, true), isNull(entryTable.deletedAt), eq(entryTable.locale, locale), entryAccessSql((await listTypes()).filter(typeIsPublic), PUBLIC))));

  const entries = await hooks.filters.apply('sitemap.entries', [...rows
    .filter((row) => (row.isHomepage || row.path) && !isNoIndex(row.settings))
    .map((row) => ({
      loc: row.isHomepage ? `${baseUrl}/` : `${baseUrl}${row.path}`,
      lastmod: (row.publishedAt ?? row.updatedAt).toISOString().split('T')[0],
    })),
  ...(await listingAddresses(settings, locale)).map((path) => `${languagePrefix(locale)}${path}`)
    .filter((path) => !rows.some((row) => row.path === path))
    .map((path) => ({ loc: `${baseUrl}${path}`, lastmod: undefined })),
  ], { site: settings });
  const urls = entries.map(({ loc, lastmod }) => [
    '  <url>',
    `    <loc>${escapeXml(loc)}</loc>`,
    ...(lastmod ? [`    <lastmod>${escapeXml(lastmod)}</lastmod>`] : []),
    '  </url>',
  ].join('\n'));

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
  ].join('\n');

  return reply.type('application/xml').send(xml);
}

// ─── Route Registration ────────────────────────────────────────────────

export async function publicRendererRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /robots.txt — auto-generated robots.txt
   */
  fastify.get('/robots.txt', async (_request: FastifyRequest, reply: FastifyReply) => {
    const settings = await getSettings();
    const baseUrl = settings.siteUrl ? settings.siteUrl.replace(/\/$/, '') : '';

    const robotsTxt = [
      'User-agent: *',
      'Allow: /',
      '',
      'Disallow: /pp-admin/',
      '',
      // Crawlers may still read the pages, so that they see their "noindex"
      ...(baseUrl && settings.allowIndexing
        ? ['', ...extraLanguages(settings)].map((locale) => `Sitemap: ${baseUrl}${languagePrefix(locale)}/sitemap.xml`)
        : []),
    ].filter(Boolean).join('\n');

    return reply.type('text/plain').send(robotsTxt);
  });

  /**
   * GET /sitemap.xml — published pages and posts, without the ones marked "noindex". Each other
   * language has its own at /<code>/sitemap.xml
   */
  fastify.get('/sitemap.xml', async (_request: FastifyRequest, reply: FastifyReply) => sendSitemap(reply, await getSettings(), ''));

  /**
   * GET /pp-scripts/<id>.<hash>.js — a longer script or stylesheet. The hash is in the name, so the
   * browser may keep it
   */
  // The pictures of the starter layouts
  fastify.get('/pp-starter/:file', async (request: FastifyRequest, reply: FastifyReply) => {
    const name = String((request.params as { file: string }).file).replace(/\.svg$/, '');
    if (!Object.hasOwn(STARTER_IMAGES, name)) return reply.status(404).send('Not found');
    return reply
      .header('Content-Security-Policy', "default-src 'none'; sandbox")
      .header('Cache-Control', 'public, max-age=86400')
      .type('image/svg+xml')
      .send(STARTER_IMAGES[name]);
  });

  fastify.get(`${SCRIPT_FILES}/:file`, async (request: FastifyRequest, reply: FastifyReply) => {
    const match = /^([\w-]+)\.([0-9a-f]{16})\.(js|css)$/.exec((request.params as { file: string }).file);
    const rows = match && !env.PAGEPRESS_SAFE_MODE ? await loadScripts() : [];
    const row = rows.find((script) => script.id === match![1] && script.type === match![3]);
    // A script that is off is only served to the user who tries it
    const tried = !!row && !row.enabled && testCookieIds(request).includes(row.id) && (await scriptVisitorOf(request)).testing.has(row.id);
    const file = row && (row.enabled || tried) ? scriptFile(row, rows) : null;
    if (!file || file.hash !== match![2]) return reply.status(404).type('text/plain').send('Not found');

    return reply
      .header('Cache-Control', tried ? 'private, no-store' : 'public, max-age=31536000, immutable')
      .type(file.type === 'css' ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8')
      .send(file.content);
  });

  /**
   * GET / — Homepage (configurable via settings)
   */
  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const answered = await intercept(request, reply);
    if (answered) return answered;

    const settings = await getSettings();
    const viewer = await viewerOf(request);

    // Find the homepage by isHomepage flag
    const result = await pageQuery()
      .where(and(eq(pages.isHomepage, true), eq(pages.published, true), eq(pages.type, 'page')))
      .limit(1);

    const page = result[0];
    if (!page) {
      // If no homepage found, try to return a helpful response
      return sendPage(reply, await render404(settings, viewer, await scriptVisitorOf(request)), 404);
    }

    const audience = await visitorOf(request);
    const restricted = !!page.access;
    if (restricted && !staffMay(audience, 'pages.read') && !allows(page.access, audience)) return refuse(request, reply, audience);

    return sendList(request, reply, guarded(await renderPage(withSettings(page), settings, {
      viewer, member: audience.member, visitor: await scriptVisitorOf(request), query: paramsOf(request),
    }), restricted));
  });

  /**
   * Every other address: the redirects first, then the pages and posts by their address.
   * A trailing slash is removed with a redirect, /home goes to the homepage, and the rest is a 404 page
   */
  fastify.get('/*', async (request: FastifyRequest, reply: FastifyReply) => {
    const rest = (request.params as { '*': string })['*'];
    const pathname = `/${rest}`;
    const query = request.url.includes('?') ? request.url.slice(request.url.indexOf('?')) : '';

    if (rest.endsWith('/')) {
      return redirectTo(reply, 301, `${pathname.replace(/\/+$/, '')}${query}`);
    }
    // The admin API, the uploads and the fonts have their own handlers: the reserved parts are never pages
    if (isReservedAddress(pathname)) return sendNotFound(request, reply);

    const answered = await intercept(request, reply);
    if (answered) return answered;

    const [redirect] = await db.select().from(redirects).where(eq(redirects.fromPath, pathname)).limit(1);
    if (redirect) {
      await db
        .update(redirects)
        .set({ hits: sql`${redirects.hits} + 1`, lastHitAt: new Date() })
        .where(eq(redirects.id, redirect.id));
      return redirectTo(reply, redirect.status, `${redirect.toPath}${query}`);
    }

    // The homepage has the address /, so /home is an old one
    if (pathname === '/home') return redirectTo(reply, 301, `/${query}`);

    const settings = await getSettings();
    const viewer = await viewerOf(request);
    const { locale, rest: local } = splitLanguage(settings, pathname);
    const lang = languageOf(settings, locale);
    if (locale && local === '/sitemap.xml') return sendSitemap(reply, settings, locale);

    const findPage = (where: SQL) => pageQuery().where(and(where, eq(pages.published, true), eq(pages.type, 'page'))).limit(1);
    let [page] = await findPage(and(eq(pages.path, pathname), eq(pages.locale, locale))!);
    const findEntry = (path: string, inLocale: string) => db.select({ id: entryTable.id }).from(entryTable)
      .where(and(eq(entryTable.path, path), eq(entryTable.locale, inLocale), eq(entryTable.published, true), isNull(entryTable.deletedAt)))
      .limit(1);
    let [found] = page ? [] : await findEntry(pathname, locale);
    // The main language stands in for a translation that is missing, when the site says so
    if (!page && !found && locale && lang.fallback) {
      [page] = await findPage(and(local === '/' ? eq(pages.isHomepage, true) : eq(pages.path, local), eq(pages.locale, ''))!);
      if (!page) [found] = await findEntry(local, '');
    }

    const params = paramsOf(request);
    const audience = await visitorOf(request);
    const member = audience.member;
    if (page) {
      const restricted = !!page.access;
      if (restricted && !staffMay(audience, 'pages.read') && !allows(page.access, audience)) return refuse(request, reply, audience);
      return sendList(request, reply, guarded(await renderPage(withSettings(page), settings, {
        viewer, member, visitor: await scriptVisitorOf(request), query: params, lang,
      }), restricted));
    }
    if (found) {
      const entry = await getEntry(found.id);
      const type = await getTypeById(entry.typeId);
      if (!entryVisible(type, entry, audience)) return refuse(request, reply, audience);
      return sendList(request, reply, guarded(await renderPage({ ...entryRow(entry), contentJson: entry.contentJson }, settings, {
        viewer, member, visitor: await scriptVisitorOf(request), query: params, entry: await entryViewOf(entry), lang,
      }), !!entry.access || !typeIsPublic(type)));
    }

    const feed = await rssFeed(local, settings, locale);
    if (feed) return reply.header('Cache-Control', 'no-cache').type('application/rss+xml; charset=utf-8').send(feed);

    const listing = await findListing(local, params, settings, lang);
    if (!listing) return sendNotFound(request, reply);
    if (listing.feed) listing.feed = `${lang.prefix}${listing.feed}`;
    if (listing.kind !== 'search') {
      const type = (await listTypes()).find((one) => one.slug === listing.info.type)!;
      if (!typeReadable(type, audience)) return refuse(request, reply, audience);
    }
    const stub = {
      id: '', title: listing.info.title, slug: '', path: pathname, contentJson: null, isHomepage: false, settings: {},
    };
    return sendList(request, reply, await renderPage(stub, settings, {
      viewer, member, visitor: await scriptVisitorOf(request), query: params, listing, lang,
    }));
  });
}

// ─── XML Escape Helper ─────────────────────────────────────────────────

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
