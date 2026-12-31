// POST /pp-forms/:formId — a visitor sends a form. The only public route that stores something, so it is
// limited per address, and everything is checked against the published page

import type { FastifyInstance, FastifyRequest } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { TOKEN_FIELD, TRAP_FIELD, TURNSTILE_FIELD, type SubmissionValue } from '@pagepress/types';
import { db } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import { env } from '../lib/env.js';
import { formSubmissions, type FormSubmissionRow } from '../lib/schema.js';
import { loadForm, type FormDefinition } from '../lib/form-definition.js';
import { checkSubmission, MAX_FILE_MB, MAX_FILES, type Accepted, type UploadedFile } from '../lib/form-validation.js';
import { formTokenIsHuman } from '../lib/form-token.js';
import { turnstileSecret } from '../lib/form-settings.js';
import { folderHasRoom, ipHash, messagesSince, storeFile } from '../lib/submissions.js';
import { queueActions } from '../lib/form-actions.js';
import { renderFormPage } from '../lib/form-page.js';
import { languageOf, splitLanguage } from '@pagepress/types';
import { getSettings } from '../lib/settings-service.js';
import { textOf } from '../lib/renderer.js';
import { viewerOf } from '../lib/viewer.js';
import { csrfValid, memberOf } from '../lib/members.js';
import { allows, entryVisible, staffMay, type Audience } from '../lib/access.js';
import { memberCreate } from '../lib/member-entries.js';
import { getType, getTypeById } from '../lib/content-types.js';
import { entries, pages } from '../lib/schema.js';
import { eq } from 'drizzle-orm';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import { safeUrl } from '@pagepress/blocks';

const paramsSchema = z.strictObject({ formId: z.string().max(220) });
const PER_MINUTE = 10;
const PER_HOUR = 30;

interface Sent {
  values: Map<string, string>;
  files: Map<string, UploadedFile>;
}

/** Only multipart is read. The first value of a name counts */
async function read(request: FastifyRequest): Promise<Sent | null> {
  if (!request.isMultipart()) return null;
  const sent: Sent = { values: new Map(), files: new Map() };
  const parts = request.parts({
    limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: MAX_FILES, fields: 100, fieldSize: 40_000, parts: 120 },
  });
  for await (const part of parts) {
    if (part.type === 'file') {
      const data = await part.toBuffer().catch((error: { code?: string }) => {
        if (error.code === 'FST_REQ_FILE_TOO_LARGE') return null;
        throw error;
      });
      // A file field that was left empty sends a part without a name
      if (part.filename && !sent.files.has(part.fieldname)) {
        sent.files.set(part.fieldname, { filename: part.filename, data: data ?? Buffer.alloc(0), truncated: data === null || part.file.truncated });
      }
    } else if (typeof part.value === 'string' && !sent.values.has(part.fieldname)) {
      sent.values.set(part.fieldname, part.value);
    }
  }
  return sent;
}

const hostOf = (address: string): string | null => {
  try {
    return new URL(address).host;
  } catch {
    return null;
  }
};

/** Whether the browser says the form was on this site */
export async function fromThisSite(request: FastifyRequest): Promise<boolean> {
  const origin = request.headers.origin ?? request.headers.referer;
  const host = origin && hostOf(origin);
  if (!host) return false;
  const own = [hostOf(`${request.protocol}://${request.headers.host ?? ''}`), hostOf(env.PUBLIC_URL ?? ''), hostOf((await getSettings()).siteUrl)];
  return own.includes(host);
}

async function passesTurnstile(form: FormDefinition, sent: Sent): Promise<boolean> {
  if (form.props.turnstile !== true) return true;
  const secret = await turnstileSecret();
  if (!secret) return true;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret, response: sent.values.get(TURNSTILE_FIELD) ?? '' }),
      signal: AbortSignal.timeout(10_000),
    });
    return ((await response.json()) as { success?: unknown }).success === true;
  } catch {
    // The message goes to the spam folder, where it is not lost
    return false;
  }
}

/** The path the form was on, for the inbox. Only the path: a query may hold personal data */
function pageOf(request: FastifyRequest): string {
  try {
    return new URL(request.headers.referer ?? '').pathname.slice(0, 300);
  } catch {
    return '';
  }
}

/** A path of this site, or a full web address */
function redirectOf(form: FormDefinition): string {
  const url = safeUrl(form.props.redirectUrl);
  return /^\/(?![/\\])|^https?:\/\//i.test(url) ? url : '';
}

/** A form on a protected page or entry is as protected as that */
async function mayUse(key: string, audience: Audience): Promise<boolean> {
  const [kind = '', id = ''] = key.split('.');
  if (kind === 'p') {
    const [row] = await db.select({ access: pages.access }).from(pages).where(eq(pages.id, id));
    return !row || staffMay(audience, 'pages.read') || allows(row.access, audience);
  }
  if (kind === 'e') {
    const [row] = await db.select().from(entries).where(eq(entries.id, id));
    return !row || entryVisible(await getTypeById(row.typeId), row, audience);
  }
  return true;
}

/** A form that makes an entry of a type members may write to: it belongs to the member who sends it */
async function memberEntry(form: FormDefinition, member: MemberInfo | null, accepted: Accepted): Promise<boolean> {
  const slug = typeof form.props.entryType === 'string' ? form.props.entryType.trim() : '';
  if (!slug || !member) return false;
  const type = await getType(slug).catch(() => null);
  if (!type?.settings.access?.create) return false;
  const values: Record<string, string> = {};
  for (const field of type.fields.map((one) => one.key).concat('title')) {
    const answer = accepted.values.find((item) => item.name === field);
    if (answer && typeof answer.value === 'string') values[field] = answer.value;
  }
  await memberCreate(member, slug, values);
  return true;
}

async function save(request: FastifyRequest, form: FormDefinition, accepted: Accepted, spam: boolean, hash: string): Promise<FormSubmissionRow> {
  const data: SubmissionValue[] = [];
  for (const item of accepted.values) {
    const file = accepted.files.get(item.name);
    data.push(file && typeof item.value === 'object'
      ? { ...item, value: { ...item.value, file: await storeFile(file.data, file.ext) } }
      : item);
  }
  const row: FormSubmissionRow = {
    id: randomUUID(), formId: form.key, formName: form.name, data, status: spam ? 'spam' : 'new',
    page: pageOf(request), ipHash: hash, createdAt: new Date(),
  };
  await db.insert(formSubmissions).values(row);
  return row;
}

export async function formSubmitRoutes(fastify: FastifyInstance, options: { limitRequests: boolean }): Promise<void> {
  if (options.limitRequests) {
    await fastify.register(rateLimit, { global: true, max: PER_MINUTE, timeWindow: '1 minute' });
  }

  fastify.post('/:formId', async (request, reply) => {
    const { formId } = paramsSchema.parse(request.params);
    const viewer = await viewerOf(request);
    const member = await memberOf(request);
    let form = await loadForm(formId, {
      loggedIn: !!viewer, role: viewer?.role ?? 'visitor', isHomepage: false, memberGroups: member?.groups ?? null,
    });
    if (form && !await mayUse(formId, { member, permissions: viewer?.permissions ?? [] })) form = null;
    const wantsJson = (request.headers.accept ?? '').includes('application/json');
    reply.header('Cache-Control', 'no-store');
    // Answered in the language of the page the form is on
    const settings = await getSettings();
    const lang = languageOf(settings, splitLanguage(settings, pageOf(request)).locale);
    const text = (english: string) => textOf(lang)?.(english) ?? english;

    const refuse = async (status: number, english: string) => {
      const failure = text(english);
      if (wantsJson || !form) return reply.status(status).send({ success: false, error: failure });
      return reply.status(status).type('text/html').send(await renderFormPage(form, viewer, { failure }, member, lang));
    };
    if (!form) return refuse(404, 'This form does not exist any more. Reload the page.');

    const sent = await read(request);
    if (!sent) return refuse(415, 'This form must be sent as form data.');

    const hash = ipHash(request.ip);
    if (await messagesSince(hash, new Date(Date.now() - 3_600_000)) >= PER_HOUR) {
      return refuse(429, 'Too many messages. Please try again later.');
    }

    const accepted = checkSubmission(form.fields, sent.values, sent.files);
    if (Object.keys(accepted.errors).length > 0) {
      accepted.errors = Object.fromEntries(Object.entries(accepted.errors).map(([name, error]) => [name, text(error)]));
      if (wantsJson) return reply.status(422).send({ success: false, error: text('Check the form'), errors: accepted.errors });
      return reply.status(422).type('text/html')
        .send(await renderFormPage(form, viewer, { values: accepted.typed, errors: accepted.errors }, member, lang));
    }
    const bytes = [...accepted.files.values()].reduce((sum, file) => sum + file.data.length, 0);
    if (bytes > 0 && !await folderHasRoom(bytes)) return refuse(507, 'Files cannot be received at the moment.');

    // A bot learns nothing: a suspicious message gets the same answer, and waits in the spam folder
    const spam = (sent.values.get(TRAP_FIELD) ?? '') !== ''
      || !formTokenIsHuman(form.key, sent.values.get(TOKEN_FIELD) ?? '')
      || !await fromThisSite(request)
      || !await passesTurnstile(form, sent);

    // Only with the token of the session, so that no other page can make a member create entries
    const owner = member && csrfValid(request, member, sent.values.get('_csrf')) && !spam ? member : null;
    let owned = false;
    try {
      owned = await memberEntry(form, owner, accepted);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return refuse(error.statusCode, error.message);
    }
    const submission = await save(request, form, accepted, spam, hash);
    if (!spam) {
      // The message is stored: a problem here must not make the visitor send it again
      await queueActions(owned ? { ...form, props: { ...form.props, entryType: '' } } : form, submission).catch((error: unknown) => request.log.error({ err: error }, 'Could not queue the actions of a form'));
    }

    const redirect = redirectOf(form);
    const message = typeof form.props.successMessage === 'string' && form.props.successMessage
      ? form.props.successMessage
      : text('Thank you, your message has been sent.');
    if (wantsJson) return reply.send({ success: true, data: redirect ? { redirect } : { message } });
    if (redirect) return reply.status(303).header('Location', redirect).send();
    return reply.type('text/html').send(await renderFormPage(form, viewer, { message }, member, lang));
  });
}
