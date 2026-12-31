// Email. `sendEmail()` only adds a job: the job builds the message, lets the `email.send` filter at it
// and delivers it by SMTP, or stores it in the log where nothing is really sent (EMAIL_DELIVERY=capture)

import { randomUUID } from 'crypto';
import { eq, lt } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import {
  DEFAULT_EMAIL_TEXTS, DEFAULT_SMTP, DEFAULT_THEME, EMAIL_TEMPLATES, emailTextSchema,
  type EmailTemplateName, type EmailText, type SmtpInput, type SmtpView,
} from '@pagepress/types';
import { db } from './db.js';
import { env } from './env.js';
import { emailLog, siteSettings } from './schema.js';
import { addJob, defineJob } from './jobs.js';
import { decryptSecret, encryptSecret } from './secrets.js';
import { getSettings } from './settings-service.js';
import { getTheme } from './theme-service.js';
import { hooks } from './hooks.js';
import { badRequest } from './errors.js';

/** Keys of site_settings that are not settings: the settings API does not return them */
const SMTP_KEY = 'emailSmtp';
const TEXTS_KEY = 'emailTemplates';
const LOG_DAYS = 30;
const JOB = 'email.send';

async function readKey(key: string): Promise<unknown> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
  return row?.value ?? null;
}

async function writeKey(key: string, value: unknown): Promise<void> {
  const updatedAt = new Date();
  await db.insert(siteSettings).values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt } });
}

// ─── Server ────────────────────────────────────────────────────────────

type StoredSmtp = Omit<SmtpView, 'hasPassword'> & { password?: string };

async function storedSmtp(): Promise<StoredSmtp> {
  const defaults: StoredSmtp & { hasPassword?: boolean } = { ...DEFAULT_SMTP };
  delete defaults.hasPassword;
  return { ...defaults, ...(await readKey(SMTP_KEY) as Partial<StoredSmtp> | null) };
}

export async function getSmtp(): Promise<SmtpView> {
  const { password, ...rest } = await storedSmtp();
  return { ...rest, hasPassword: !!password };
}

export async function saveSmtp(input: SmtpInput): Promise<SmtpView> {
  const current = await storedSmtp();
  const { password, ...rest } = input;
  // The stored password is never sent to another server than the one it was entered for
  if (password === undefined && current.password && (rest.host !== current.host || rest.user !== current.user)) {
    const message = 'Enter the password again, because the server or the user changed';
    throw badRequest(message, { password: [message] });
  }
  const stored = password === undefined ? current.password : password === '' ? undefined : encryptSecret(password);
  await writeKey(SMTP_KEY, { ...rest, ...(stored ? { password: stored } : {}) });
  return getSmtp();
}

/** Whether an email that is sent now can arrive */
export async function canSendEmail(): Promise<boolean> {
  if (env.EMAIL_DELIVERY === 'capture') return true;
  const { host, from } = await storedSmtp();
  return host !== '' && from !== '';
}

// ─── Texts and layout ──────────────────────────────────────────────────

export async function getEmailTexts(): Promise<Record<EmailTemplateName, EmailText>> {
  const stored = z.partialRecord(z.enum(EMAIL_TEMPLATES), emailTextSchema).safeParse(await readKey(TEXTS_KEY) ?? {});
  return { ...DEFAULT_EMAIL_TEXTS, ...(stored.success ? stored.data : {}) };
}

/** `null` goes back to the built-in text */
export async function saveEmailText(name: EmailTemplateName, text: EmailText | null): Promise<void> {
  const stored = { ...(await readKey(TEXTS_KEY) as Partial<Record<EmailTemplateName, EmailText>> | null) };
  if (text) stored[name] = text;
  else delete stored[name];
  await writeKey(TEXTS_KEY, stored);
}

/** Where links in emails start. Never taken from the request in production: anyone can send any Host */
export async function linkBase(requestOrigin?: string): Promise<string | null> {
  const address = env.PUBLIC_URL || (await getSettings()).siteUrl || (env.EMAIL_DELIVERY === 'capture' ? requestOrigin : '');
  return address ? address.replace(/\/+$/, '') : null;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
const fill = (value: string, data: Record<string, string>) =>
  value.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => (Object.hasOwn(data, name) ? data[name]! : whole));

export interface Message {
  subject: string;
  html: string;
  text: string;
}

/** The shared layout: logo and colours from the settings and the theme */
async function layout(subject: string, body: string, data: Record<string, string>): Promise<Message> {
  const settings = await getSettings();
  const theme = await getTheme();
  const color = theme.colors.find((c) => c.id === 'primary')?.value ?? DEFAULT_THEME.colors[0]!.value;
  const safeColor = /^[#a-zA-Z0-9(),.% ]+$/.test(color) ? color : '#3b82f6';
  const base = await linkBase();
  const logo = settings.logoUrl.startsWith('/') ? (base ? base + settings.logoUrl : '') : settings.logoUrl;

  const paragraphs = body.split(/\n{2,}/).map((paragraph) => {
    if (paragraph.trim() === '{{link}}' && data.link) {
      return `<p style="margin:24px 0"><a href="${escapeHtml(data.link)}" style="background:${safeColor};color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">Open the link</a></p>`
        + `<p style="margin:0 0 16px;font-size:12px;color:#6b7280;word-break:break-all">${escapeHtml(data.link)}</p>`;
    }
    return `<p style="margin:0 0 16px">${escapeHtml(fill(paragraph, data)).replace(/\n/g, '<br>')}</p>`;
  });
  const heading = logo
    ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(settings.siteTitle)}" style="max-height:48px;max-width:200px">`
    : `<strong style="font-size:18px">${escapeHtml(settings.siteTitle)}</strong>`;

  return {
    subject: oneLine(subject),
    text: fill(body, data),
    html: `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,sans-serif;color:#111827;line-height:1.5">`
      + `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;border-top:4px solid ${safeColor};padding:32px">`
      + `<div style="margin-bottom:24px">${heading}</div>${paragraphs.join('')}</div></body></html>`,
  };
}

/** A template with its texts filled in. `text` previews texts that are not saved yet */
export async function renderEmail(template: EmailTemplateName, data: Record<string, string>, text?: EmailText): Promise<Message> {
  const { subject, body } = text ?? (await getEmailTexts())[template];
  const all = { siteName: (await getSettings()).siteTitle, ...data };
  return layout(fill(subject, all), body, all);
}

// ─── Sending ───────────────────────────────────────────────────────────

interface Attachment { filename: string; contentType: string; content: string }

export type SendEmailInput =
  | { to: string; template: EmailTemplateName; data?: Record<string, string>; maxAttempts?: number }
  | {
    to: string; template: 'custom'; subject: string; text: string; replyTo?: string; maxAttempts?: number;
    /** `content` is base64, so that it can be kept in the job */
    attachments?: Attachment[];
  };

/** Encrypted in the job, because it may hold a link that logs somebody in */
type Mail = SendEmailInput;
interface EmailPayload {
  logId: string;
  mail: string;
}

/** Queue an email. Returns the ID of the job and of the log entry */
export async function sendEmail(input: SendEmailInput): Promise<{ jobId: string; logId: string }> {
  const logId = randomUUID();
  const subject = input.template === 'custom' ? input.subject : (await renderEmail(input.template, input.data ?? {})).subject;
  await db.insert(emailLog).values({ id: logId, recipient: input.to, subject: oneLine(subject), status: 'queued', createdAt: new Date() });
  const payload: EmailPayload = { logId, mail: encryptSecret(JSON.stringify(input)) };
  const jobId = await addJob(JOB, payload, { maxAttempts: input.maxAttempts });
  return { jobId, logId };
}

async function transport(smtp: StoredSmtp, message: Message & { to: string; replyTo?: string; attachments?: Attachment[] }): Promise<void> {
  if (!smtp.host || !smtp.from) throw new Error('Email is not set up: enter the SMTP server and the sender');
  const client = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.password ? decryptSecret(smtp.password) : '' } } : {}),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await client.sendMail({
      from: { name: smtp.fromName, address: smtp.from },
      to: { name: '', address: message.to },
      // The sender of the site stays the From, or the mail ends up in spam
      ...(message.replyTo ? { replyTo: { name: '', address: message.replyTo } } : {}),
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.attachments?.length
        ? { attachments: message.attachments.map((one) => ({ ...one, filename: oneLine(one.filename), content: Buffer.from(one.content, 'base64') })) }
        : {}),
    });
  } finally {
    client.close();
  }
}

async function deliver(payload: unknown): Promise<void> {
  const { logId, mail } = payload as EmailPayload;
  const input = JSON.parse(decryptSecret(mail)) as Mail;
  try {
    const built = input.template === 'custom'
      ? await layout(input.subject, input.text, {})
      : await renderEmail(input.template, input.data ?? {});
    const value = await hooks.filters.apply('email.send', {
      to: input.to, ...built, ...(input.template === 'custom' && input.replyTo ? { replyTo: input.replyTo } : {}),
    }, { template: input.template });
    const subject = oneLine(value.subject);
    const capture = env.EMAIL_DELIVERY === 'capture';
    const attachments = input.template === 'custom' ? input.attachments ?? [] : [];
    if (!value.handled && !capture) await transport(await storedSmtp(), { ...value, subject, attachments });
    // Where nothing is sent, the log at least says what would have been attached
    const listed = attachments.map((one) => `\n[Attachment: ${oneLine(one.filename)}, ${Buffer.from(one.content, 'base64').length} bytes]`).join('');
    await db.update(emailLog).set({
      recipient: value.to, subject, error: null,
      status: capture && !value.handled ? 'captured' : 'sent',
      ...(capture ? { html: value.html, text: value.text + listed } : {}),
    }).where(eq(emailLog.id, logId));
  } catch (error) {
    await db.update(emailLog).set({ error: error instanceof Error ? error.message : String(error) }).where(eq(emailLog.id, logId));
    throw error;
  }
}

export function defineEmailJob(): void {
  defineJob(JOB, {
    handler: deliver,
    onFailed: (payload) => db.update(emailLog).set({ status: 'failed' }).where(eq(emailLog.id, (payload as EmailPayload).logId)),
  });
}

export async function pruneEmailLog(now = new Date()): Promise<void> {
  await db.delete(emailLog).where(lt(emailLog.createdAt, new Date(now.getTime() - LOG_DAYS * 86_400_000)));
}
