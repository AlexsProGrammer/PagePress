// PagePress v0.0.37 - 2026-12-30
// Theme and page settings routes — hardened with consistent responses, removed manual try/catch

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { themeUpdateSchema } from '@pagepress/types';
import { db, contentTypes, entries, pageSettings, pages } from '../lib/db.js';
import { contentPermission, type Permission } from '@pagepress/types';
import { audit } from '../lib/activity-log.js';
import { getTheme, updateStoredTheme } from '../lib/theme-service.js';
import { assertPermissions, type Actor } from '../lib/permissions.js';
import { notFound } from '../lib/errors.js';
import { requireAuth, requirePermission, requireContent } from '../middleware/auth.js';

/**
 * Zod schema for page SEO settings
 */
const seoSettingsSchema = z.object({
  metaTitle: z.string(),
  metaDescription: z.string(),
  noIndex: z.boolean(),
  noFollow: z.boolean(),
}).partial();

/**
 * Zod schema for page social settings
 */
const socialSettingsSchema = z.object({
  ogTitle: z.string(),
  ogDescription: z.string(),
  ogImage: z.string(),
}).partial();

/**
 * Zod schema for page custom code
 */
const customCodeSchema = z.object({
  css: z.string(),
  jsHead: z.string(),
  jsBody: z.string(),
}).partial();

/**
 * Zod schema for page settings update
 */
export const pageSettingsUpdateSchema = z.object({
  disableHeader: z.boolean().optional(),
  disableFooter: z.boolean().optional(),
  customBodyClass: z.string().optional(),
  seo: seoSettingsSchema.optional(),
  social: socialSettingsSchema.optional(),
  customCode: customCodeSchema.optional(),
}).partial();

/**
 * The settings of a page are in page_settings, those of an entry in its own row. Each needs its own
 * permissions, and templates, which are pages too, the template permission as well.
 * Returns the entry, if the ID is one
 */
async function assertSettingsAccess(actor: Actor, pageId: string, action: 'read' | 'update') {
  const [entry] = await db
    .select({ type: contentTypes.slug, deletedAt: entries.deletedAt, settings: entries.settings })
    .from(entries).innerJoin(contentTypes, eq(contentTypes.id, entries.typeId))
    .where(eq(entries.id, pageId)).limit(1);
  if (entry) {
    if (entry.deletedAt) throw notFound('Entry not found');
    assertPermissions(actor, contentPermission(entry.type, action) as Permission);
    return entry;
  }
  assertPermissions(actor, `pages.${action}`);
  const [page] = await db.select({ type: pages.type, deletedAt: pages.deletedAt }).from(pages).where(eq(pages.id, pageId)).limit(1);
  if (page?.deletedAt) throw notFound('Page not found');
  if (page?.type === 'template') assertPermissions(actor, `templates.${action}`);
  return null;
}

/**
 * Sending the stored code back unchanged is not writing code
 */
function customCodeChanged(before: unknown, after: z.infer<typeof customCodeSchema>): boolean {
  const old = (before ?? {}) as z.infer<typeof customCodeSchema>;
  return (['css', 'jsHead', 'jsBody'] as const).some((key) => (old[key] ?? '') !== (after[key] ?? ''));
}

/**
 * Theme routes registration
 */
export async function themeRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /theme - Get global theme settings
   */
  fastify.get(
    '/',
    { preHandler: [requireAuth, requirePermission('theme.read')] },
    async (_request: FastifyRequest, reply: FastifyReply) => {
      return reply.send({ success: true, data: { settings: await getTheme() } });
    }
  );

  /**
   * PUT /theme - Update global theme settings
   */
  fastify.put(
    '/',
    { preHandler: [requireAuth, requirePermission('theme.update')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const parsed = themeUpdateSchema.parse(request.body);
      const theme = await updateStoredTheme((stored) => deepMerge(stored, parsed), {
        sections: Object.keys(parsed),
        origin: { user: request.user!, ip: request.ip },
      });

      return reply.send({ success: true, data: { settings: theme } });
    }
  );

  /**
   * GET /theme/page/:pageId - Get page-specific settings
   */
  fastify.get<{ Params: { pageId: string } }>(
    '/page/:pageId',
    { preHandler: [requireAuth, requireContent('read', 'pages.read')] },
    async (request: FastifyRequest<{ Params: { pageId: string } }>, reply: FastifyReply) => {
      const { pageId } = request.params;
      const entry = await assertSettingsAccess(request.user!, pageId, 'read');
      if (entry) return reply.send({ success: true, data: { settings: entry.settings ?? {} } });

      const result = await db
        .select()
        .from(pageSettings)
        .where(eq(pageSettings.pageId, pageId));

      return reply.send({
        success: true,
        data: { settings: result[0]?.settings || {} },
      });
    }
  );

  /**
   * PUT /theme/page/:pageId - Update page-specific settings
   */
  fastify.put<{ Params: { pageId: string } }>(
    '/page/:pageId',
    { preHandler: [requireAuth, requireContent('update', 'pages.update')] },
    async (request: FastifyRequest<{ Params: { pageId: string } }>, reply: FastifyReply) => {
      const { pageId } = request.params;
      const parsed = pageSettingsUpdateSchema.parse(request.body);
      const entry = await assertSettingsAccess(request.user!, pageId, 'update');
      if (entry) {
        const merged = { ...entry.settings, ...parsed };
        if (parsed.customCode && customCodeChanged(entry.settings?.customCode, parsed.customCode)) {
          assertPermissions(request.user!, 'code.write');
        }
        await db.update(entries).set({ settings: merged, updatedAt: new Date() }).where(eq(entries.id, pageId));
        await audit(request, 'entry.settings_update', { type: 'entry', id: pageId }, { keys: Object.keys(parsed) });
        return reply.send({ success: true, data: { settings: merged } });
      }

      const existing = await db
        .select()
        .from(pageSettings)
        .where(eq(pageSettings.pageId, pageId));

      const currentSettings = (existing[0]?.settings as Record<string, unknown>) || {};
      const newSettings = { ...currentSettings, ...parsed };
      if (parsed.customCode && customCodeChanged(currentSettings.customCode, parsed.customCode)) {
        assertPermissions(request.user!, 'code.write');
      }

      if (existing.length === 0) {
        await db.insert(pageSettings).values({
          pageId,
          settings: newSettings,
          updatedAt: new Date(),
        });
      } else {
        await db
          .update(pageSettings)
          .set({ settings: newSettings, updatedAt: new Date() })
          .where(eq(pageSettings.pageId, pageId));
      }
      // The keys only: the values can be custom code
      await audit(request, 'page.settings_update', { type: 'page', id: pageId }, { keys: Object.keys(parsed) });

      return reply.send({ success: true, data: { settings: newSettings } });
    }
  );
}

/**
 * Deep merge utility for nested objects
 */
function deepMerge(
  target: Record<string, unknown>,
  source: Record<string, unknown>
): Record<string, unknown> {
  const result = { ...target };

  for (const key of Object.keys(source)) {
    const sourceValue = source[key];
    const targetValue = target[key];

    if (
      sourceValue !== null &&
      typeof sourceValue === 'object' &&
      !Array.isArray(sourceValue) &&
      targetValue !== null &&
      typeof targetValue === 'object' &&
      !Array.isArray(targetValue)
    ) {
      result[key] = deepMerge(
        targetValue as Record<string, unknown>,
        sourceValue as Record<string, unknown>
      );
    } else {
      result[key] = sourceValue;
    }
  }

  return result;
}
