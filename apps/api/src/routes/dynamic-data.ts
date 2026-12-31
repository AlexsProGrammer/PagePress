// PagePress v0.0.33 - 2026-12-30
// Dynamic data resolution route — resolves dynamic tags to actual values

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DYNAMIC_DATA_FIELDS, SOCIAL_LABELS, SOCIAL_NETWORKS, type DynamicDataField } from '@pagepress/types';
import { eq } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { loadPageInfo, resolveField } from '../lib/dynamic-data.js';
import { entries, pages } from '../lib/schema.js';
import type { PageInfo, RenderContext } from '../lib/render-context.js';
import { getSettings } from '../lib/settings-service.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

/**
 * Request body schema for resolving dynamic data
 */
const resolveRequestSchema = z.object({
  fields: z.array(z.enum(DYNAMIC_DATA_FIELDS as [DynamicDataField, ...DynamicDataField[]])).min(1).max(50),
  context: z.object({
    pageId: z.string().optional(),
    userId: z.string().optional(),
  }).optional(),
});

/** The page of the builder, or null when it does not exist */
async function loadPageById(pageId: string): Promise<PageInfo | null> {
  const [row] = await db
    .select({
      id: pages.id,
      title: pages.title,
      slug: pages.slug,
      isHomepage: pages.isHomepage,
      createdAt: pages.createdAt,
      authorId: pages.authorId,
    })
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  if (row) return loadPageInfo(row);
  const [entry] = await db
    .select({ id: entries.id, title: entries.title, slug: entries.slug, createdAt: entries.createdAt, authorId: entries.authorId })
    .from(entries).where(eq(entries.id, pageId)).limit(1);
  return entry ? loadPageInfo(entry) : null;
}

/**
 * Register dynamic data routes
 */
export async function dynamicDataRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * POST /dynamic-data/resolve
   * Resolves a list of dynamic data fields to their current values, as the public page would show them.
   */
  fastify.post(
    '/resolve',
    { preHandler: [requireAuth, requirePermission('pages.read')] },
    async (request, reply) => {
      const { fields, context } = resolveRequestSchema.parse(request.body);

      const needsPage = fields.some((field) => field.startsWith('page.'));
      const ctx: RenderContext = {
        site: await getSettings(),
        page: needsPage && context?.pageId ? await loadPageById(context.pageId) : null,
        viewer: request.user ?? null,
        item: null,
      };

      const resolved: Record<string, string> = {};
      for (const field of fields) {
        resolved[field] = resolveField(field, ctx);
      }

      return reply.send({
        success: true,
        data: { resolved },
      });
    }
  );

  /**
   * GET /dynamic-data/sources
   * Returns the list of available dynamic data sources for the picker UI.
   */
  fastify.get(
    '/sources',
    { preHandler: [requireAuth, requirePermission('pages.read')] },
    async (_request, reply) => {
      const sources = [
        // Site
        { field: 'site.title', label: 'Site Title', category: 'site', description: 'The name of the website', valueType: 'text' },
        { field: 'site.description', label: 'Site Description', category: 'site', description: 'The site meta description', valueType: 'text' },
        { field: 'site.url', label: 'Site URL', category: 'site', description: 'The site base URL', valueType: 'url' },
        { field: 'site.logo', label: 'Site Logo', category: 'site', description: 'The logo from the settings', valueType: 'image' },
        ...SOCIAL_NETWORKS.map((network) => ({
          field: `site.social.${network}`, label: `${SOCIAL_LABELS[network]} Link`, category: 'site',
          description: 'Social profile from the settings', valueType: 'url',
        })),
        // Member
        { field: 'member.name', label: 'Member Name', category: 'member', description: 'The logged-in member', valueType: 'text' },
        { field: 'member.email', label: 'Member Email', category: 'member', description: 'Email of the logged-in member', valueType: 'text' },
        // Page
        { field: 'page.title', label: 'Page Title', category: 'page', description: 'Current page title', valueType: 'text' },
        { field: 'page.slug', label: 'Page Slug', category: 'page', description: 'Current page slug', valueType: 'text' },
        { field: 'page.date', label: 'Page Date', category: 'page', description: 'Page creation date', valueType: 'date' },
        { field: 'page.author', label: 'Page Author', category: 'page', description: 'Page author username', valueType: 'text' },
        // User
        { field: 'user.name', label: 'User Name', category: 'user', description: 'Current logged-in user name', valueType: 'text' },
        { field: 'user.email', label: 'User Email', category: 'user', description: 'Current logged-in user email', valueType: 'text' },
        { field: 'user.role', label: 'User Role', category: 'user', description: 'Current user role (admin/editor)', valueType: 'text' },
      ];

      return reply.send({
        success: true,
        data: { sources },
      });
    }
  );
}
