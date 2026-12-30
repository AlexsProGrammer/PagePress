// PagePress v0.0.33 - 2026-12-30
// Public Renderer Routes — serves rendered pages to end users

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { eq, and } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { pages } from '../lib/schema.js';
import { renderPage, render404, type RenderedPage } from '../lib/page-renderer.js';
import { getSettings } from '../lib/settings-service.js';
import { viewerOf } from '../lib/viewer.js';

/** A page that shows the visitor's own data is never stored by a cache or the browser */
function sendPage(reply: FastifyReply, rendered: RenderedPage, status = 200) {
  if (rendered.personal) reply.header('Cache-Control', 'private, no-store');
  return reply.status(status).type('text/html').send(rendered.html);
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
   * GET /sitemap.xml — auto-generated sitemap of published pages
   */
  fastify.get('/sitemap.xml', async (_request: FastifyRequest, reply: FastifyReply) => {
    const settings = await getSettings();
    const baseUrl = settings.siteUrl ? settings.siteUrl.replace(/\/$/, '') : '';

    if (!baseUrl || !settings.allowIndexing) {
      return reply.type('application/xml').send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`
      );
    }

    // Get all published pages (not templates)
    const publishedPages = await db
      .select({
        slug: pages.slug,
        isHomepage: pages.isHomepage,
        updatedAt: pages.updatedAt,
        publishedAt: pages.publishedAt,
      })
      .from(pages)
      .where(and(eq(pages.published, true), eq(pages.type, 'page')));

    const urls = publishedPages.map((page) => {
      const loc = page.isHomepage
        ? baseUrl
        : `${baseUrl}/${page.slug}`;
      const lastmod = (page.publishedAt ?? page.updatedAt).toISOString().split('T')[0];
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
        contentJson: pages.contentJson,
        headerTemplateId: pages.headerTemplateId,
        footerTemplateId: pages.footerTemplateId,
        isHomepage: pages.isHomepage,
        createdAt: pages.createdAt,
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
   * GET /:slug — Dynamic page routing
   */
  fastify.get<{ Params: { slug: string } }>(
    '/:slug',
    async (request: FastifyRequest<{ Params: { slug: string } }>, reply: FastifyReply) => {
      const { slug } = request.params;

      // Skip reserved paths (handled by other routes/static plugins)
      if (slug === 'uploads' || slug === 'pp-admin') {
        return; // Let other handlers deal with these
      }

      const settings = await getSettings();
      const viewer = await viewerOf(request);

      // Find the page by slug
      const result = await db
        .select({
          id: pages.id,
          title: pages.title,
          slug: pages.slug,
          contentJson: pages.contentJson,
          headerTemplateId: pages.headerTemplateId,
          footerTemplateId: pages.footerTemplateId,
          isHomepage: pages.isHomepage,
          createdAt: pages.createdAt,
          authorId: pages.authorId,
        })
        .from(pages)
        .where(and(eq(pages.slug, slug), eq(pages.published, true), eq(pages.type, 'page')))
        .limit(1);

      const page = result[0];
      if (!page) {
        return sendPage(reply, await render404(settings, viewer), 404);
      }

      return sendPage(reply, await renderPage(page, settings, { viewer }));
    },
  );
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
