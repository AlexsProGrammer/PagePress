// One search over everything the admin can open. Each kind is only searched with the permission to read it

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, desc, inArray, isNull, ne, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { contentPermission, type Permission, type SearchResult } from '@pagepress/types';
import { db } from '../lib/db.js';
import { entries, globalElements, media, pages, sectionTemplates, users } from '../lib/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { listTypes } from '../lib/content-types.js';

const PER_KIND = 5;

const searchSchema = z.strictObject({
  q: z.string().trim().min(1).max(100),
});

/** A LIKE pattern in which `%` and `_` of the search stand for themselves */
function contains(column: AnyColumn, q: string): SQL {
  const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  return sql`${column} LIKE ${pattern} ESCAPE '\\'`;
}

/**
 * Register the search route. Any logged-in user may search, and only finds what their permissions allow
 */
export async function searchRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', { preHandler: [requireAuth] }, async (request, reply) => {
    const { q } = searchSchema.parse(request.query);
    const may = (permission: Permission) => request.user!.permissions.includes(permission);
    const results: SearchResult[] = [];

    if (may('pages.read')) {
      // Page templates are pages too, and need the template permission as well
      const found = await db
        .select({ id: pages.id, title: pages.title, path: pages.path, type: pages.type })
        .from(pages)
        .where(and(
          isNull(pages.deletedAt),
          or(contains(pages.title, q), contains(pages.slug, q), contains(pages.path, q)),
          may('templates.read') ? undefined : ne(pages.type, 'template'),
        ))
        .orderBy(desc(pages.updatedAt))
        .limit(PER_KIND * 2);
      for (const row of found) {
        results.push({
          kind: row.type === 'template' ? 'template' : 'page',
          id: row.id,
          title: row.title,
          detail: row.path ?? undefined,
        });
      }
    }

    const types = (await listTypes()).filter((type) => may(contentPermission(type.slug, 'read') as Permission));
    if (types.length > 0) {
      const found = await db
        .select({ id: entries.id, title: entries.title, path: entries.path, typeId: entries.typeId })
        .from(entries)
        .where(and(
          isNull(entries.deletedAt),
          inArray(entries.typeId, types.map((type) => type.id)),
          or(contains(entries.title, q), contains(entries.slug, q), contains(entries.path, q)),
        ))
        .orderBy(desc(entries.updatedAt))
        .limit(PER_KIND * 2);
      results.push(...found.map((row) => {
        const type = types.find((one) => one.id === row.typeId)!;
        return { kind: 'entry' as const, id: row.id, title: row.title, detail: row.path ?? type.name, type: type.slug };
      }));
    }

    if (may('templates.read')) {
      const sections = await db
        .select({ id: sectionTemplates.id, title: sectionTemplates.name })
        .from(sectionTemplates)
        .where(and(contains(sectionTemplates.name, q), isNull(sectionTemplates.deletedAt)))
        .limit(PER_KIND);
      results.push(...sections.map((row) => ({ kind: 'sectionTemplate' as const, ...row })));

      const elements = await db
        .select({ id: globalElements.id, title: globalElements.title })
        .from(globalElements)
        .where(contains(globalElements.title, q))
        .limit(PER_KIND);
      results.push(...elements.map((row) => ({ kind: 'globalElement' as const, ...row })));
    }

    if (may('media.read')) {
      const files = await db
        .select({ id: media.id, title: media.title, originalName: media.originalName })
        .from(media)
        .where(or(contains(media.originalName, q), contains(media.title, q), contains(media.altText, q)))
        .orderBy(desc(media.createdAt))
        .limit(PER_KIND);
      results.push(...files.map((row) => ({
        kind: 'media' as const,
        id: row.id,
        title: row.title || row.originalName,
        detail: row.title ? row.originalName : undefined,
      })));
    }

    if (may('users.read')) {
      const found = await db
        .select({ id: users.id, title: users.username, detail: users.email })
        .from(users)
        .where(or(contains(users.username, q), contains(users.email, q)))
        .limit(PER_KIND);
      results.push(...found.map((row) => ({ kind: 'user' as const, ...row })));
    }

    return reply.send({ success: true, data: { results } });
  });
}
