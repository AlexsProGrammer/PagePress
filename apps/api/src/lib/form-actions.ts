// What happens with a message once it is saved: emails, a webhook, an entry and the hooks of plugins.
// Each is a job, so that one that fails is tried again and the message is never lost

import { and, eq, gte, ne } from 'drizzle-orm';
import { z } from 'zod';
import { contentPermission, type Permission, type SubmissionValue } from '@pagepress/types';
import { db } from './db.js';
import { formSubmissions, users, type FormSubmissionRow } from './schema.js';
import { addJob, defineJob } from './jobs.js';
import { sendEmail } from './email.js';
import { webhooks } from './webhook.js';
import { getType } from './content-types.js';
import { createEntry } from './entries.js';
import { resolveRole } from './permissions.js';
import { hooks } from './hooks.js';
import type { FormDefinition } from './form-definition.js';

const JOB = 'forms.action';
/** Confirmations one address may get in a day, so that the form cannot be used to flood a mailbox */
const CONFIRMATIONS_PER_DAY = 3;
const CONFIRM_VALUE_LENGTH = 200;

export type FormAction =
  | { type: 'email'; to: string; subject: string; text: string; replyTo?: string }
  | { type: 'confirm'; to: string; subject: string; text: string }
  | { type: 'webhook'; url: string }
  | { type: 'entry'; contentType: string; authorId: string | null }
  | { type: 'hook' };

const string = (value: unknown): string => (typeof value === 'string' ? value : '');
const address = z.email().max(254);
const oneLine = (value: string) => value.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

export const valueText = (value: SubmissionValue['value']): string =>
  (typeof value === 'string' ? value : value.originalName);

/** `{{name}}` of a field, `{{form}}` and `{{all}}`. Unknown names stay. The mail layout escapes the result */
export function fillFields(template: string, formName: string, data: readonly SubmissionValue[], longest = Infinity): string {
  const short = (value: string) => (value.length > longest ? `${value.slice(0, longest)}…` : value);
  const values = new Map(data.map((item) => [item.name, short(valueText(item.value))]));
  values.set('form', formName);
  values.set('all', data.map((item) => `${item.label}: ${short(valueText(item.value))}`).join('\n'));
  return template.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (whole, name: string) => values.get(name) ?? whole);
}

/** The first email field with an answer is the sender */
export function senderOf(data: readonly SubmissionValue[]): string | null {
  const found = data.find((item) => item.type === 'email' && address.safeParse(item.value).success);
  return found ? String(found.value) : null;
}

async function confirmationsToday(email: string): Promise<number> {
  const since = new Date(Date.now() - 86_400_000);
  const rows = await db.select({ data: formSubmissions.data }).from(formSubmissions)
    .where(and(gte(formSubmissions.createdAt, since), ne(formSubmissions.status, 'spam')));
  const wanted = email.toLowerCase();
  return rows.filter((row) => senderOf(row.data)?.toLowerCase() === wanted).length;
}

/** The actions of a saved message, in the order they run */
export async function queueActions(form: FormDefinition, submission: FormSubmissionRow): Promise<void> {
  const { props } = form;
  const { data, formName } = submission;
  const sender = senderOf(data);
  const actions: FormAction[] = [];

  const recipients = string(props.notifyTo).split(',').map((item) => item.trim()).filter((item) => address.safeParse(item).success);
  for (const to of recipients.slice(0, 5)) {
    actions.push({
      type: 'email', to,
      subject: oneLine(fillFields(string(props.notifySubject) || 'New message: {{form}}', formName, data)).slice(0, 200),
      text: fillFields(string(props.notifyText) || '{{all}}', formName, data),
      ...(sender && { replyTo: sender }),
    });
  }
  if (props.confirmation === true && sender && await confirmationsToday(sender) <= CONFIRMATIONS_PER_DAY) {
    actions.push({
      type: 'confirm', to: sender,
      subject: oneLine(fillFields(string(props.confirmSubject) || 'We got your message', formName, data, CONFIRM_VALUE_LENGTH)).slice(0, 200),
      text: fillFields(string(props.confirmText) || '{{all}}', formName, data, CONFIRM_VALUE_LENGTH),
    });
  }
  if (string(props.webhookUrl).trim()) actions.push({ type: 'webhook', url: string(props.webhookUrl).trim() });
  if (string(props.entryType).trim()) actions.push({ type: 'entry', contentType: string(props.entryType).trim(), authorId: form.authorId });
  actions.push({ type: 'hook' });

  // The same time would leave the order open
  const now = Date.now();
  for (const [index, action] of actions.entries()) {
    await addJob(JOB, { submissionId: submission.id, action }, { runAt: new Date(now - actions.length + index) });
  }
}

/** The entry is a draft, made with the rights of the person who wrote the page */
async function makeEntry(action: Extract<FormAction, { type: 'entry' }>, submission: FormSubmissionRow): Promise<void> {
  const [user] = action.authorId
    ? await db.select({
      id: users.id, username: users.username, email: users.email, role: users.role, roleId: users.roleId, createdAt: users.createdAt,
    }).from(users).where(eq(users.id, action.authorId))
    : [];
  if (!user) throw new Error('The author of the form no longer exists, so no entry can be made');
  const actor = { ...user, ...await resolveRole(user) };
  const type = await getType(action.contentType);
  if (!actor.permissions.includes(contentPermission(type.slug, 'create') as Permission)) {
    throw new Error(`The author of the form may not create entries of the type "${type.slug}"`);
  }

  const entryData: Record<string, unknown> = {};
  for (const field of type.fields) {
    const answer = submission.data.find((item) => item.name === field.key);
    if (!answer) continue;
    const value = valueText(answer.value);
    if (field.type === 'text' || field.type === 'longtext' || field.type === 'date' || field.type === 'select') entryData[field.key] = value;
    else if (field.type === 'number') entryData[field.key] = Number(value);
    else if (field.type === 'switch') entryData[field.key] = value === 'yes';
  }
  const title = submission.data.find((item) => item.name === 'title') ?? submission.data.find((item) => item.type === 'text');
  await createEntry(actor, type, {
    title: oneLine(title ? valueText(title.value) : submission.formName).slice(0, 200) || submission.formName,
    data: entryData,
    published: false,
  });
}

async function run(payload: unknown): Promise<void> {
  const { submissionId, action } = payload as { submissionId: string; action: FormAction };
  // Deleted in the meantime: there is nothing to send
  const [submission] = await db.select().from(formSubmissions).where(eq(formSubmissions.id, submissionId));
  if (!submission || submission.status === 'spam') return;

  if (action.type === 'email') {
    await sendEmail({ to: action.to, template: 'custom', subject: action.subject, text: action.text, replyTo: action.replyTo });
  } else if (action.type === 'confirm') {
    await sendEmail({ to: action.to, template: 'custom', subject: action.subject, text: action.text });
  } else if (action.type === 'webhook') {
    await webhooks.post(action.url, {
      form: { id: submission.formId, name: submission.formName },
      submission: { id: submission.id, page: submission.page, createdAt: submission.createdAt.toISOString() },
      data: Object.fromEntries(submission.data.map((item) => [item.name, valueText(item.value)])),
    });
  } else if (action.type === 'entry') {
    await makeEntry(action, submission);
  } else {
    await hooks.actions.emit('form.submitted', {
      formId: submission.formId,
      formName: submission.formName,
      submissionId: submission.id,
      page: submission.page,
      data: Object.fromEntries(submission.data.map((item) => [item.name, valueText(item.value)])),
    });
  }
}

export function defineFormActionJob(): void {
  defineJob(JOB, { handler: run });
}
