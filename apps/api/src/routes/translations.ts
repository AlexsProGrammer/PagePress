// The translations of pages, entries, menus, global elements and terms. Reading needs the read
// permission of the thing, making one the create permission

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { contentPermission, extraLanguages, languageName, TRANSLATABLE_KINDS, type Permission, type TranslatableKind } from '@pagepress/types';
import { db } from '../lib/db.js';
import { contentTypes, entries, pages } from '../lib/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { getSettings } from '../lib/settings-service.js';
import { forbidden, notFound } from '../lib/errors.js';
import { createTranslation, markUpToDate, translationsOf } from '../lib/translations.js';

const paramsSchema = z.strictObject({ kind: z.enum(TRANSLATABLE_KINDS), id: z.string().min(1).max(100) });
const createSchema = z.strictObject({ locale: z.string().max(10) });

async function permissionFor(kind: TranslatableKind, id: string, action: 'read' | 'create' | 'update'): Promise<Permission> {
  if (kind === 'menu') return 'menus.update';
  if (kind === 'element') return `templates.${action}`;
  if (kind === 'term') return 'types.manage';
  if (kind === 'entry') {
    const [row] = await db.select({ slug: contentTypes.slug }).from(entries)
      .innerJoin(contentTypes, eq(contentTypes.id, entries.typeId)).where(eq(entries.id, id));
    if (!row) throw notFound('Entry not found');
    return contentPermission(row.slug, action) as Permission;
  }
  const [row] = await db.select({ type: pages.type }).from(pages).where(eq(pages.id, id));
  if (!row) throw notFound('Page not found');
  return `${row.type === 'template' ? 'templates' : 'pages'}.${action}`;
}

export async function translationsRoutes(fastify: FastifyInstance): Promise<void> {
  const signedIn = { preHandler: [requireAuth] };
  // Which permission exactly depends on the thing. Who may change nothing is refused before that is looked up
  const writer = {
    preHandler: [requireAuth, async (request: FastifyRequest) => {
      const writes = request.user!.permissions.some((one) => one === 'menus.update' || one === 'types.manage' || /\.(create|update)$/.test(one));
      if (!writes) throw forbidden('Permission denied');
    }],
  };

  /** GET /translations/languages - The languages of the site, the main one first with an empty locale */
  fastify.get('/languages', signedIn, async (_request, reply) => {
    const settings = await getSettings();
    const languages = ['', ...extraLanguages(settings)].map((locale) => ({
      locale, tag: locale || settings.language, name: languageName(locale || settings.language),
    }));
    return reply.send({ success: true, data: { languages } });
  });

  fastify.get('/:kind/:id', signedIn, async (request, reply) => {
    const { kind, id } = paramsSchema.parse(request.params);
    assertPermissions(request.user!, await permissionFor(kind, id, 'read'));
    return reply.send({ success: true, data: { translations: await translationsOf(kind, id) } });
  });

  fastify.post('/:kind/:id', writer, async (request, reply) => {
    const { kind, id } = paramsSchema.parse(request.params);
    const { locale } = createSchema.parse(request.body);
    assertPermissions(request.user!, await permissionFor(kind, id, 'create'));
    const made = await createTranslation(request.user!, kind, id, locale);
    await audit(request, `${kind}.translate`, { type: kind, id: made.id, name: made.title }, { from: id, locale });
    return reply.status(201).send({ success: true, data: { id: made.id } });
  });

  /** POST /translations/:kind/:id/up-to-date - The changes of the original are taken over */
  fastify.post('/:kind/:id/up-to-date', writer, async (request, reply) => {
    const { kind, id } = paramsSchema.parse(request.params);
    assertPermissions(request.user!, await permissionFor(kind, id, 'update'));
    await markUpToDate(kind, id);
    await audit(request, `${kind}.translation-checked`, { type: kind, id, name: id });
    return reply.send({ success: true, data: { message: 'Marked as up to date' } });
  });
}
