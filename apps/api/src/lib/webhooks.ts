// Webhooks of the site: which events go where, signed, sent as jobs and written down. An event is only
// sent while the person who set the webhook up may read what it is about

import { createHmac, randomBytes, randomUUID } from 'crypto';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { Hooks } from '@pagepress/plugin-sdk';
import {
  contentPermission, webhookInputSchema, type Permission, type WebhookDelivery, type WebhookEvent,
  type WebhookInput, type WebhookSummary,
} from '@pagepress/types';
import { db } from './db.js';
import { users, webhookDeliveries, webhookEndpoints, type WebhookRow } from './schema.js';
import { resolveRole, type Actor } from './permissions.js';
import { decryptSecret, encryptSecret } from './secrets.js';
import { addJob, defineJob } from './jobs.js';
import { assertPublicAddress, webhooks } from './webhook.js';
import { badRequest, forbidden, notFound } from './errors.js';

const JOB = 'webhook.send';
const KEEP_MS = 30 * 86_400_000;

/** The permission that reading the subject of an event needs */
const readPermissions = (event: WebhookEvent, type?: string): Permission =>
  event.startsWith('page.') ? 'pages.read'
    : event.startsWith('media.') ? 'media.read'
      : event.startsWith('form.') ? 'forms.read'
        : contentPermission(type ?? 'post', 'read') as Permission;

/** `t=<seconds>,v1=<hex>`: an HMAC of `<seconds>.<body>`. A receiver refuses old times, against replays */
export function sign(secret: string, body: string, now = new Date()): string {
  const time = Math.floor(now.getTime() / 1000);
  return `t=${time},v1=${createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')}`;
}

async function assertMayUse(actor: Actor, events: readonly WebhookEvent[]): Promise<void> {
  for (const event of events) {
    // Entry events are filtered by type when they happen
    if (event.startsWith('entry.')) continue;
    if (!actor.permissions.includes(readPermissions(event))) {
      throw forbidden(`Missing permission: ${readPermissions(event)}`);
    }
  }
}

async function checked(actor: Actor, input: WebhookInput) {
  const data = webhookInputSchema.parse(input);
  await assertMayUse(actor, data.events);
  try {
    await assertPublicAddress(data.url);
  } catch (error) {
    throw badRequest((error as Error).message);
  }
  return data;
}

export async function createWebhook(actor: Actor & { id: string }, input: WebhookInput): Promise<{ id: string; secret: string }> {
  const data = await checked(actor, input);
  const id = randomUUID();
  const secret = `whsec_${randomBytes(32).toString('base64url')}`;
  await db.insert(webhookEndpoints).values({ id, ...data, secret: encryptSecret(secret), createdBy: actor.id, createdAt: new Date() });
  return { id, secret };
}

/** Saving a webhook makes the person who saves it the one whose rights count */
export async function updateWebhook(actor: Actor & { id: string }, id: string, input: WebhookInput): Promise<void> {
  const data = await checked(actor, input);
  const { rowsAffected } = await db.update(webhookEndpoints).set({ ...data, createdBy: actor.id }).where(eq(webhookEndpoints.id, id));
  if (rowsAffected === 0) throw notFound('Webhook not found');
}

export async function deleteWebhook(id: string): Promise<string> {
  const [row] = await db.delete(webhookEndpoints).where(eq(webhookEndpoints.id, id)).returning({ name: webhookEndpoints.name });
  if (!row) throw notFound('Webhook not found');
  return row.name;
}

const summary = (row: WebhookRow): WebhookSummary => ({
  id: row.id, name: row.name, url: row.url, events: row.events, enabled: row.enabled, createdAt: row.createdAt.toISOString(),
});

export async function listWebhooks(): Promise<WebhookSummary[]> {
  return (await db.select().from(webhookEndpoints).orderBy(desc(webhookEndpoints.createdAt))).map(summary);
}

export async function listDeliveries(webhookId: string): Promise<WebhookDelivery[]> {
  const rows = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhookId, webhookId))
    .orderBy(desc(webhookDeliveries.createdAt)).limit(50);
  return rows.map(({ payload: _payload, webhookId: _id, createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString() }));
}

const queue = (deliveryId: string) => addJob(JOB, { deliveryId }, { uniqueKey: `webhook:${deliveryId}` });

export async function sendAgain(webhookId: string, deliveryId: string): Promise<void> {
  const { rowsAffected } = await db.update(webhookDeliveries).set({ status: 'pending', error: null })
    .where(and(eq(webhookDeliveries.id, deliveryId), eq(webhookDeliveries.webhookId, webhookId)));
  if (rowsAffected === 0) throw notFound('Delivery not found');
  await queue(deliveryId);
}

/** Write down and queue an event for every webhook that asks for it and may see it */
export async function emitWebhooks(event: WebhookEvent, data: Record<string, unknown>, type?: string): Promise<void> {
  const rows = await db.select().from(webhookEndpoints).where(eq(webhookEndpoints.enabled, true));
  for (const row of rows.filter((one) => one.events.includes(event))) {
    const [owner] = row.createdBy ? await db.select().from(users).where(eq(users.id, row.createdBy)) : [];
    if (!owner || !(await resolveRole(owner)).permissions.includes(readPermissions(event, type))) continue;
    const id = randomUUID();
    const now = new Date();
    const payload = JSON.stringify({ id, event, createdAt: now.toISOString(), data });
    await db.insert(webhookDeliveries).values({ id, webhookId: row.id, event, payload, status: 'pending', createdAt: now });
    await queue(id);
  }
}

async function deliver(job: unknown): Promise<void> {
  const { deliveryId } = job as { deliveryId: string };
  const [found] = await db.select({ delivery: webhookDeliveries, hook: webhookEndpoints }).from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.webhookId))
    .where(eq(webhookDeliveries.id, deliveryId));
  // Deleted or switched off in the meantime: nothing is sent
  if (!found || !found.hook.enabled) return;
  const { delivery, hook } = found;
  let responseStatus: number | null = null;
  let failure: Error | null = null;
  try {
    responseStatus = await webhooks.send(hook.url, delivery.payload, {
      'X-PagePress-Event': delivery.event,
      'X-PagePress-Delivery': delivery.id,
      'X-PagePress-Signature': sign(decryptSecret(hook.secret), delivery.payload),
    });
    if (responseStatus < 200 || responseStatus >= 300) failure = new Error(`The webhook answered with status ${responseStatus}`);
  } catch (error) {
    failure = error as Error;
  }
  await db.update(webhookDeliveries).set({
    status: failure ? 'failed' : 'ok', responseStatus, error: failure?.message.slice(0, 500) ?? null, attempts: delivery.attempts + 1,
  }).where(eq(webhookDeliveries.id, delivery.id));
  // The job runner tries again, with longer pauses
  if (failure) throw failure;
}

export function defineWebhookJobs(): void {
  defineJob(JOB, { handler: deliver });
  defineJob('webhook.prune', {
    schedule: 'daily',
    handler: () => db.delete(webhookDeliveries).where(lt(webhookDeliveries.createdAt, new Date(Date.now() - KEEP_MS))),
  });
}

const OWNER = 'webhooks';

export function registerWebhookHooks(hooks: Hooks): void {
  hooks.removeOwner(OWNER);
  const options = { owner: OWNER };
  const { actions } = hooks;
  for (const event of ['page.published', 'page.unpublished', 'page.deleted'] as const) {
    actions.on(event, ({ page }) => emitWebhooks(event, { id: page.id, type: page.type, title: page.title, slug: page.slug, path: page.path }), options);
  }
  for (const event of ['entry.published', 'entry.unpublished', 'entry.deleted'] as const) {
    actions.on(event, ({ entry }) => emitWebhooks(event, {
      id: entry.id, type: entry.type, title: entry.title, slug: entry.slug, path: entry.path, fields: entry.data,
    }, entry.type), options);
  }
  for (const event of ['media.uploaded', 'media.deleted'] as const) {
    actions.on(event, ({ media }) => emitWebhooks(event, { id: media.id, name: media.originalName, url: media.url, mimeType: media.mimeType }), options);
  }
  actions.on('form.submitted', ({ formId, formName, submissionId, page, data }) =>
    emitWebhooks('form.submitted', { formId, formName, submissionId, page, fields: data }), options);
}
