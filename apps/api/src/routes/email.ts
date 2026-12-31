// Email setup, templates, log and the jobs that were given up. For super admins only: whoever controls
// the mail server or reads the log can take over every account with a reset link

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { desc, eq, isNotNull, sql } from 'drizzle-orm';
import {
  EMAIL_TEMPLATES, EMAIL_VARIABLES, emailTextSchema, smtpSchema, type EmailLogEntry, type EmailTemplateName, type FailedJob,
} from '@pagepress/types';
import { db } from '../lib/db.js';
import { emailLog } from '../lib/schema.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';
import { audit } from '../lib/activity-log.js';
import { env } from '../lib/env.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getEmailTexts, getSmtp, renderEmail, saveEmailText, saveSmtp, sendEmail } from '../lib/email.js';
import { dismissJob, failedJobs, retryJob, runJob } from '../lib/jobs.js';
import { emailSchema } from '../lib/validation.js';

const templateParams = z.strictObject({ name: z.enum(EMAIL_TEMPLATES) });
const idParams = z.strictObject({ id: z.string().min(1).max(100) });

/** Values that stand in for real ones in the preview */
function sample(name: EmailTemplateName): Record<string, string> {
  const values: Record<string, string> = {
    username: 'alex', inviter: 'alex', email: 'new@example.com', link: 'https://example.com/pp-admin/…',
  };
  return Object.fromEntries(EMAIL_VARIABLES[name].filter((key) => key in values).map((key) => [key, values[key]!]));
}

export async function emailRoutes(fastify: FastifyInstance): Promise<void> {
  const superAdmin = { preHandler: [requireAuth, requireSuperAdmin] };

  fastify.get('/settings', superAdmin, async (_request, reply) => {
    return reply.send({ success: true, data: { smtp: await getSmtp(), delivery: env.EMAIL_DELIVERY } });
  });

  fastify.put('/settings', superAdmin, async (request, reply) => {
    const input = smtpSchema.parse(request.body);
    const smtp = await saveSmtp(input);
    await audit(request, 'email.settings', { type: 'settings', name: 'Email server' }, { host: smtp.host, user: smtp.user });
    return reply.send({ success: true, data: { smtp, delivery: env.EMAIL_DELIVERY } });
  });

  /** Sends right away, once, and answers with what happened */
  fastify.post('/test', superAdmin, async (request, reply) => {
    const { to } = z.strictObject({ to: emailSchema }).parse(request.body);
    const { jobId, logId } = await sendEmail({ to, template: 'test', maxAttempts: 1 });
    await runJob(jobId);
    const [entry] = await db.select({ status: emailLog.status, error: emailLog.error }).from(emailLog).where(eq(emailLog.id, logId));
    await audit(request, 'email.test', { type: 'email', id: logId }, { status: entry!.status });
    if (entry!.error) throw badRequest(`The test email could not be sent: ${entry!.error}`);
    return reply.send({ success: true, data: { status: entry!.status } });
  });

  fastify.get('/templates', superAdmin, async (_request, reply) => {
    return reply.send({ success: true, data: { templates: await getEmailTexts() } });
  });

  fastify.put('/templates/:name', superAdmin, async (request, reply) => {
    const { name } = templateParams.parse(request.params);
    await saveEmailText(name, emailTextSchema.parse(request.body));
    await audit(request, 'email.template', { type: 'email', name });
    return reply.send({ success: true, data: { templates: await getEmailTexts() } });
  });

  /** Back to the built-in text */
  fastify.delete('/templates/:name', superAdmin, async (request, reply) => {
    const { name } = templateParams.parse(request.params);
    await saveEmailText(name, null);
    await audit(request, 'email.template_reset', { type: 'email', name });
    return reply.send({ success: true, data: { templates: await getEmailTexts() } });
  });

  /** Changes nothing: the texts of the form as an email */
  fastify.post('/templates/:name/preview', superAdmin, async (request, reply) => {
    const { name } = templateParams.parse(request.params);
    const message = await renderEmail(name, sample(name), emailTextSchema.parse(request.body));
    return reply.send({ success: true, data: message });
  });

  fastify.get('/log', superAdmin, async (_request, reply) => {
    const rows = await db
      .select({
        id: emailLog.id, recipient: emailLog.recipient, subject: emailLog.subject, status: emailLog.status,
        error: emailLog.error, createdAt: emailLog.createdAt,
        hasContent: sql<boolean>`${isNotNull(emailLog.text)}`.mapWith(Boolean),
      })
      .from(emailLog)
      .orderBy(desc(emailLog.createdAt), desc(sql`rowid`))
      .limit(100);
    const entries: EmailLogEntry[] = rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    return reply.send({ success: true, data: { entries } });
  });

  /** The text of a captured email. Where email is really sent, none is kept */
  fastify.get('/log/:id', superAdmin, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const [entry] = await db.select({ html: emailLog.html, text: emailLog.text }).from(emailLog).where(eq(emailLog.id, id));
    if (!entry || env.EMAIL_DELIVERY !== 'capture') throw notFound('Email not found');
    return reply.send({ success: true, data: entry });
  });

  fastify.get('/jobs', superAdmin, async (_request, reply) => {
    const jobs: FailedJob[] = (await failedJobs()).map((job) => ({
      id: job.id, type: job.type, error: job.lastError, failedAt: job.failedAt!.toISOString(),
    }));
    return reply.send({ success: true, data: { jobs } });
  });

  fastify.post('/jobs/:id/retry', superAdmin, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    if (!await retryJob(id)) throw notFound('Job not found');
    await audit(request, 'job.retry', { type: 'job', id });
    return reply.send({ success: true, data: { message: 'The job runs again' } });
  });

  fastify.delete('/jobs/:id', superAdmin, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    if (!await dismissJob(id)) throw notFound('Job not found');
    await audit(request, 'job.dismiss', { type: 'job', id });
    return reply.send({ success: true, data: { message: 'Removed' } });
  });
}
