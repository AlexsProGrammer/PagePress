// Export and import of a site. Both need site.transfer, and each part of a file the permission of its area

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CONFLICT_CHOICES, TRANSFER_PARTS } from '@pagepress/types';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { assertPermissions } from '../lib/permissions.js';
import { audit } from '../lib/activity-log.js';
import { badRequest } from '../lib/errors.js';
import { exportSite } from '../lib/transfer/export.js';
import { MAX_ARCHIVE_BYTES, readArchive } from '../lib/transfer/archive.js';
import { analyzeSite, importSite } from '../lib/transfer/import.js';
import { listImports, startWordpressImport } from '../lib/wordpress/import.js';

const exportSchema = z.strictObject({ parts: z.array(z.enum(TRANSFER_PARTS)).min(1).default([...TRANSFER_PARTS]) });
const optionsSchema = z.strictObject({
  conflicts: z.enum(CONFLICT_CHOICES).default('skip'),
  choices: z.string().max(1_000_000).transform((text, ctx) => {
    try {
      return z.record(z.string(), z.enum(CONFLICT_CHOICES)).parse(JSON.parse(text));
    } catch {
      ctx.addIssue({ code: 'custom', message: 'choices is not valid' });
      return z.NEVER;
    }
  }).optional(),
});

/** The file and the fields of a multipart request. Fields come before the file */
async function upload(request: FastifyRequest): Promise<{ data: Buffer; fields: Record<string, string> }> {
  if (!request.isMultipart()) throw badRequest('Send the file as multipart/form-data');
  const fields: Record<string, string> = {};
  for await (const part of request.parts({ limits: { fileSize: MAX_ARCHIVE_BYTES, fieldSize: 1024 * 1024 } })) {
    if (part.type === 'field') fields[part.fieldname] = String(part.value);
    else return { data: await part.toBuffer(), fields };
  }
  throw badRequest('No file uploaded');
}

export async function transferRoutes(fastify: FastifyInstance): Promise<void> {
  const may = { preHandler: [requireAuth, requirePermission('site.transfer')] };

  fastify.post('/export', may, async (request, reply) => {
    const { parts } = exportSchema.parse(request.body ?? {});
    const archive = await exportSite(request.user!, parts);
    await audit(request, 'site.export', { type: 'site' }, { parts });
    return reply
      .header('Content-Type', 'application/x-tar')
      .header('Content-Disposition', `attachment; filename="pagepress-site-${new Date().toISOString().slice(0, 10)}.tar"`)
      .header('Cache-Control', 'private, no-store')
      .send(archive);
  });

  fastify.post('/report', may, async (request, reply) => {
    const { data } = await upload(request);
    return reply.send({ success: true, data: await analyzeSite(request.user!, await readArchive(data)) });
  });

  fastify.post('/import', may, async (request, reply) => {
    const { data, fields } = await upload(request);
    const options = optionsSchema.parse(fields);
    const result = await importSite(request.user!, await readArchive(data), options);
    await audit(request, 'site.import', { type: 'site' }, { created: result.created, replaced: result.replaced });
    return reply.send({ success: true, data: result });
  });

  /** A WordPress export file. The import runs as a job; its progress is read from the list */
  fastify.post('/wordpress', may, async (request, reply) => {
    assertPermissions(request.user!, 'pages.create', 'content.post.create', 'media.create');
    const { data } = await upload(request);
    const id = await startWordpressImport(request.user!.id, 'WordPress export', data);
    await audit(request, 'site.import_wordpress', { type: 'site', id });
    return reply.status(202).send({ success: true, data: { id } });
  });

  fastify.get('/wordpress', may, async (_request, reply) => reply.send({ success: true, data: { imports: await listImports() } }));
}
