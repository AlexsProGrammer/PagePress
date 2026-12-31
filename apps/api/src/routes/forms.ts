// The messages of forms, for the admin. Reading, changing and deleting each need their own permission

import type { FastifyInstance } from 'fastify';
import { createReadStream } from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { z } from 'zod';
import { csvCell, formSettingsSchema, SUBMISSION_STATUSES, type SubmissionValue } from '@pagepress/types';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';
import { notFound } from '../lib/errors.js';
import { getFormSettings, saveFormSettings } from '../lib/form-settings.js';
import {
  deleteSubmissions, fileOf, findSubmissions, forget, formUploadsDir, listForms, messagesOf, setStatus, view,
} from '../lib/submissions.js';
import { valueText } from '../lib/form-actions.js';
import type { FormSubmissionRow } from '../lib/schema.js';

const formSchema = z.strictObject({ formId: z.string().max(220) });
const filterSchema = z.strictObject({
  status: z.enum(SUBMISSION_STATUSES).optional(),
  search: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const idsSchema = z.array(z.string().max(100)).min(1).max(500);
const statusSchema = z.strictObject({ ids: idsSchema, status: z.enum(SUBMISSION_STATUSES) });
const deleteSchema = z.strictObject({ ids: idsSchema });
const fileSchema = z.strictObject({ id: z.string().max(100), field: z.string().max(60) });
const emailSchema = z.strictObject({ email: z.email().max(254) });

const PER_PAGE = 25;

/** One column per field name, in the order they appear */
function toCsv(rows: readonly FormSubmissionRow[]): string {
  const names = [...new Set(rows.flatMap((row) => row.data.map((item) => item.name)))];
  const line = (cells: string[]) => cells.map(csvCell).join(',');
  const answer = (data: SubmissionValue[], name: string) => {
    const item = data.find((value) => value.name === name);
    return item ? valueText(item.value) : '';
  };
  return `\uFEFF${[
    line(['Date', 'Status', 'Form', 'Page', ...names]),
    ...rows.map((row) => line([row.createdAt.toISOString(), row.status, row.formName, row.page, ...names.map((name) => answer(row.data, name))])),
  ].join('\r\n')}\r\n`;
}

export async function formsRoutes(fastify: FastifyInstance): Promise<void> {
  const read = { preHandler: [requireAuth, requirePermission('forms.read')] };
  const update = { preHandler: [requireAuth, requirePermission('forms.update')] };
  const remove = { preHandler: [requireAuth, requirePermission('forms.delete')] };

  fastify.get('/', read, async (_request, reply) => reply.send({ success: true, data: { forms: await listForms() } }));

  fastify.get('/settings', { preHandler: [requireAuth, requirePermission('settings.read')] }, async (_request, reply) =>
    reply.send({ success: true, data: { settings: await getFormSettings() } }));

  fastify.put('/settings', { preHandler: [requireAuth, requirePermission('settings.update')] }, async (request, reply) => {
    const input = formSettingsSchema.parse(request.body);
    const settings = await saveFormSettings(input);
    await audit(request, 'forms.settings', { type: 'settings', name: 'forms' });
    return reply.send({ success: true, data: { settings } });
  });

  fastify.get('/:formId/submissions', read, async (request, reply) => {
    const { formId } = formSchema.parse(request.params);
    const { page, ...filter } = filterSchema.parse(request.query);
    const rows = await findSubmissions({ formId, ...filter });
    return reply.send({
      success: true,
      data: { submissions: rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(view), total: rows.length, perPage: PER_PAGE },
    });
  });

  fastify.get('/:formId/export.csv', read, async (request, reply) => {
    const { formId } = formSchema.parse(request.params);
    const { status, search } = filterSchema.parse(request.query);
    const rows = await findSubmissions({ formId, status, search });
    await audit(request, 'forms.export', { type: 'form', id: formId, name: rows[0]?.formName });
    return reply
      .header('Content-Disposition', 'attachment; filename="messages.csv"')
      .header('Cache-Control', 'no-store')
      .type('text/csv; charset=utf-8')
      .send(toCsv(rows));
  });

  fastify.put('/submissions/status', update, async (request, reply) => {
    const { ids, status } = statusSchema.parse(request.body);
    const changed = await setStatus(ids, status);
    await audit(request, 'forms.status', { type: 'form', name: status }, { count: changed });
    return reply.send({ success: true, data: { changed } });
  });

  fastify.post('/submissions/delete', remove, async (request, reply) => {
    const { ids } = deleteSchema.parse(request.body);
    const deleted = await deleteSubmissions(ids);
    await audit(request, 'forms.delete', { type: 'form' }, { count: deleted });
    return reply.send({ success: true, data: { deleted } });
  });

  /** Always a download: a file of a stranger is never shown in the browser */
  fastify.get('/submissions/:id/files/:field', read, async (request, reply) => {
    const { id, field } = fileSchema.parse(request.params);
    const file = await fileOf(id, field);
    const location = file && path.join(formUploadsDir(), file.file);
    if (!file || !location || !await fsp.stat(location).catch(() => null)) throw notFound('File not found');
    return reply
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'no-store')
      .type('application/octet-stream')
      .send(createReadStream(location));
  });

  /** Privacy requests: everything one address sent */
  fastify.post('/privacy/search', read, async (request, reply) => {
    const { email } = emailSchema.parse(request.body);
    const rows = await messagesOf(email);
    await audit(request, 'forms.privacy.search', { type: 'form' }, { count: rows.length });
    return reply.send({ success: true, data: { submissions: rows.map(view) } });
  });

  fastify.post('/privacy/delete', remove, async (request, reply) => {
    const { email } = emailSchema.parse(request.body);
    const deleted = await forget(email);
    // The address itself is not written to the log
    await audit(request, 'forms.privacy.delete', { type: 'form' }, { count: deleted });
    return reply.send({ success: true, data: { deleted } });
  });
}
