// PagePress v0.0.38 - 2026-12-30
// Public Renderer Routes — serves rendered pages to end users, the sitemap and robots.txt

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHash } from 'crypto';
import { eq, and, inArray, sql } from 'drizzle-orm';
import { isReservedAddress } from '@pagepress/types';
import { db } from '../lib/db.js';
import { notFoundPaths, pageSettings, pages, redirects } from '../lib/schema.js';
import { renderPage, render404, type RenderedPage } from '../lib/page-renderer.js';
import { getSettings } from '../lib/settings-service.js';
import { viewerOf } from '../lib/viewer.js';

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
  return sendPage(reply, await render404(settings, viewer), 404);
}

/** A redirect. Browsers keep 301s, so one is only sent when the address moved for good */
function redirectTo(reply: FastifyReply, status: number, location: string) {
  return reply.status(status).header('Location', location).send();
}

/** Attributes that say a page must stay out of search results */
function isNoIndex(settings: Record<string, unknown> | null): boolean {
  const seo = settings?.seo as { noIndex?: unknown } | undefined;
  return seo?.noIndex === true;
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
      baseUrl && settings.allowIndexing ? `Sitemap: ${baseUrl}/sitemap.xml` : '',
    ].filter(Boolean).join('\n');

    return reply.type('text/plain').send(robotsTxt);
  });

  /**
   * GET /sitemap.xml — published pages and posts, without the ones marked "noindex"
   */
  fastify.get('/sitemap.xml', async (_request: FastifyRequest, reply: FastifyReply) => {
    const settings = await getSettings();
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
      .where(and(eq(pages.published, true), inArray(pages.type, ['page', 'post'])));

    const urls = rows
      .filter((row) => (row.isHomepage || row.path) && !isNoIndex(row.settings))
      .map((row) => {
        const loc = row.isHomepage ? `${baseUrl}/` : `${baseUrl}${row.path}`;
        const lastmod = (row.publishedAt ?? row.updatedAt).toISOString().split('T')[0];
        return `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`;
      });

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls,
      '</urlset>',
    ].join('\n');

    return reply.type('application/xml').send(xml);
  });

  /**
   * GET / — Homepage (configurable via settings)
   */
  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const settings = await getSettings();
    const viewer = await viewerOf(request);

    // Find the homepage by isHomepage flag
    const result = await db
      .select({
        id: pages.id,
        title: pages.title,
        slug: pages.slug,
        path: pages.path,
        parentId: pages.parentId,
        contentJson: pages.contentJson,
        headerTemplateId: pages.headerTemplateId,
        footerTemplateId: pages.footerTemplateId,
        isHomepage: pages.isHomepage,
        type: pages.type,
        createdAt: pages.createdAt,
        publishedAt: pages.publishedAt,
        updatedAt: pages.updatedAt,
        authorId: pages.authorId,
      })
      .from(pages)
      .where(and(eq(pages.isHomepage, true), eq(pages.published, true), eq(pages.type, 'page')))
      .limit(1);

    const page = result[0];
    if (!page) {
      // If no homepage found, try to return a helpful response
      return sendPage(reply, await render404(settings, viewer), 404);
    }

    return sendPage(reply, await renderPage(page, settings, { viewer }));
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

    const [page] = await db
      .select({
        id: pages.id,
        title: pages.title,
        slug: pages.slug,
        path: pages.path,
        parentId: pages.parentId,
        contentJson: pages.contentJson,
        headerTemplateId: pages.headerTemplateId,
        footerTemplateId: pages.footerTemplateId,
        isHomepage: pages.isHomepage,
        type: pages.type,
        createdAt: pages.createdAt,
        publishedAt: pages.publishedAt,
        updatedAt: pages.updatedAt,
        authorId: pages.authorId,
      })
      .from(pages)
      .where(and(eq(pages.path, pathname), eq(pages.published, true), inArray(pages.type, ['page', 'post'])))
      .limit(1);

    if (!page) return sendNotFound(request, reply);
    return sendPage(reply, await renderPage(page, settings, { viewer }));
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
