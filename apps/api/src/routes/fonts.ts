// PagePress v0.0.31 - 2026-12-30
// Fonts of the theme: upload a WOFF2 file, or have the server fetch a Google font once

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { GOOGLE_FONTS, fontFamilyName, type InstalledFont, type Theme } from '@pagepress/types';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { logActivity } from '../lib/activity-log.js';
import { MAX_FONT_BYTES, removeFontFiles, storeGoogleFont, storeUploadedFont } from '../lib/fonts.js';
import { getTheme, updateStoredTheme } from '../lib/theme-service.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const uploadSchema = z.strictObject({
  family: fontFamilyName,
  weight: z.string().regex(/^[1-9]00( [1-9]00)?$/),
  style: z.enum(['normal', 'italic']),
});

const googleSchema = z.strictObject({
  family: z.enum(GOOGLE_FONTS),
  weights: z.array(z.number().int().min(100).max(900).multipleOf(100)).min(1).max(9),
});

const canUpdate = { preHandler: [requireAuth, requirePermission('theme.update')] };

async function record(request: FastifyRequest, action: string, font: InstalledFont): Promise<void> {
  await logActivity({
    userId: request.user!.id,
    username: request.user!.username,
    action,
    entityType: 'font',
    entityId: font.id,
    entityName: font.family,
    ipAddress: request.ip,
  });
}

/** Add faces to the family, which may have other weights already */
function addFont(font: InstalledFont): Promise<Theme> {
  return updateStoredTheme((stored) => {
    const fonts = (Array.isArray(stored.fonts) ? stored.fonts : []) as InstalledFont[];
    const existing = fonts.find((f) => f.family === font.family);
    return {
      ...stored,
      fonts: existing
        ? fonts.map((f) => (f === existing ? { ...f, files: [...f.files, ...font.files] } : f))
        : [...fonts, font],
    };
  });
}

export async function fontRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post('/upload', canUpdate, async (request, reply) => {
    const data = await request.file({ limits: { fileSize: MAX_FONT_BYTES } });
    if (!data) throw badRequest('No file uploaded');
    const content = await data.toBuffer().catch(() => {
      throw badRequest(`A font file can be at most ${MAX_FONT_BYTES / 1024 / 1024} MB`);
    });
    const fields = Object.fromEntries(
      Object.entries(data.fields).flatMap(([name, field]) =>
        field && 'value' in field ? [[name, field.value]] : []),
    );
    const { family, weight, style } = uploadSchema.parse(fields);

    const font = await storeUploadedFont(content, family, weight, style);
    const theme = await addFont(font);
    await record(request, 'font_uploaded', font);
    return reply.status(201).send({ success: true, data: { settings: theme } });
  });

  fastify.post('/google', canUpdate, async (request, reply) => {
    const { family, weights } = googleSchema.parse(request.body);
    if ((await getTheme()).fonts.some((f) => f.family === family)) {
      throw conflict(`${family} is already installed. Remove it first to change its weights`);
    }

    const font = await storeGoogleFont(family, weights);
    const theme = await addFont(font);
    await record(request, 'font_installed', font);
    return reply.status(201).send({ success: true, data: { settings: theme } });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', canUpdate, async (request, reply) => {
    const font = (await getTheme()).fonts.find((f) => f.id === request.params.id);
    if (!font) throw notFound('Font not found');

    const theme = await updateStoredTheme((stored) => ({
      ...stored,
      fonts: (stored.fonts as InstalledFont[]).filter((f) => f.id !== font.id),
    }));
    await removeFontFiles(font);
    await record(request, 'font_removed', font);
    return reply.send({ success: true, data: { settings: theme } });
  });
}
