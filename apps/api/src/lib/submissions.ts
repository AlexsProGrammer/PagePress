// The stored messages and their files. The files are in a folder that the web server never serves

import { createHash, randomUUID } from 'crypto';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { and, count, desc, eq, gte, inArray, lt, max, ne, sql, type SQL } from 'drizzle-orm';
import type { FormSummary, Submission, SubmissionFile, SubmissionStatus } from '@pagepress/types';
import { db } from './db.js';
import { emailLog, formSubmissions, type FormSubmissionRow } from './schema.js';
import { env } from './env.js';
import { getFormSettings } from './form-settings.js';

/** All uploads together may not fill the disk */
const MAX_FOLDER_BYTES = 1024 * 1024 * 1024;
export const STORED_FILE = /^[0-9a-f-]{36}\.[a-z]{3,4}$/;

export const formUploadsDir = () => path.join(path.dirname(path.resolve(env.DATABASE_URL.replace('file:', ''))), 'form-uploads');

export async function folderHasRoom(adding: number): Promise<boolean> {
  const names = await fsp.readdir(formUploadsDir()).catch(() => []);
  let size = adding;
  for (const name of names) size += (await fsp.stat(path.join(formUploadsDir(), name))).size;
  return size <= MAX_FOLDER_BYTES;
}

export async function storeFile(data: Buffer, ext: string): Promise<string> {
  await fsp.mkdir(formUploadsDir(), { recursive: true, mode: 0o700 });
  const name = `${randomUUID()}${ext}`;
  await fsp.writeFile(path.join(formUploadsDir(), name), data, { mode: 0o600 });
  return name;
}

/** Changes every day, so that visitors cannot be followed */
export function ipHash(ip: string, now = new Date()): string {
  return createHash('sha256').update(`${env.ENCRYPTION_KEY}:${now.toISOString().slice(0, 10)}:${ip}`).digest('hex');
}

export async function messagesSince(hash: string, since: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(formSubmissions)
    .where(and(eq(formSubmissions.ipHash, hash), gte(formSubmissions.createdAt, since)));
  return row?.n ?? 0;
}

export const view = ({ ipHash: _hash, createdAt, ...row }: FormSubmissionRow): Submission =>
  ({ ...row, createdAt: createdAt.toISOString() });

export async function listForms(): Promise<FormSummary[]> {
  const rows = await db.select({
    formId: formSubmissions.formId,
    // The name of the newest message, as SQLite takes the columns from the row of max()
    formName: formSubmissions.formName,
    lastAt: max(formSubmissions.createdAt),
    total: sql<number>`sum(${formSubmissions.status} <> 'spam')`,
    unread: sql<number>`sum(${formSubmissions.status} = 'new')`,
    spam: sql<number>`sum(${formSubmissions.status} = 'spam')`,
  }).from(formSubmissions).groupBy(formSubmissions.formId);
  return rows
    .map((row) => ({ ...row, lastAt: new Date(Number(row.lastAt) * (typeof row.lastAt === 'number' ? 1000 : 1)).toISOString() }))
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export interface SubmissionFilter {
  formId: string;
  status?: SubmissionStatus;
  search?: string;
}

/** Without a status, spam is left out */
export async function findSubmissions({ formId, status, search }: SubmissionFilter): Promise<FormSubmissionRow[]> {
  const conditions: Array<SQL | undefined> = [
    eq(formSubmissions.formId, formId),
    status ? eq(formSubmissions.status, status) : ne(formSubmissions.status, 'spam'),
  ];
  const rows = await db.select().from(formSubmissions).where(and(...conditions)).orderBy(desc(formSubmissions.createdAt));
  const wanted = search?.trim().toLowerCase();
  if (!wanted) return rows;
  return rows.filter((row) => row.data.some((item) =>
    (typeof item.value === 'string' ? item.value : item.value.originalName).toLowerCase().includes(wanted)));
}

const filesOf = (rows: readonly FormSubmissionRow[]): string[] => rows.flatMap((row) =>
  row.data.flatMap((item) => (typeof item.value === 'object' && STORED_FILE.test(item.value.file) ? [item.value.file] : [])));

export async function deleteSubmissions(ids: string[]): Promise<number> {
  let deleted = 0;
  for (let start = 0; start < ids.length; start += 500) {
    const part = ids.slice(start, start + 500);
    const rows = await db.delete(formSubmissions).where(inArray(formSubmissions.id, part)).returning();
    deleted += rows.length;
    for (const file of filesOf(rows)) await fsp.rm(path.join(formUploadsDir(), file), { force: true });
  }
  return deleted;
}

export async function setStatus(ids: string[], status: SubmissionStatus): Promise<number> {
  const { rowsAffected } = await db.update(formSubmissions).set({ status }).where(inArray(formSubmissions.id, ids));
  return rowsAffected;
}

export async function fileOf(id: string, field: string): Promise<SubmissionFile | null> {
  const [row] = await db.select({ data: formSubmissions.data }).from(formSubmissions).where(eq(formSubmissions.id, id));
  const value = row?.data.find((item) => item.name === field)?.value;
  return typeof value === 'object' && STORED_FILE.test(value.file) ? value : null;
}

/** Every message with this address in one of its fields */
export async function messagesOf(email: string): Promise<FormSubmissionRow[]> {
  const wanted = email.trim().toLowerCase();
  const rows = await db.select().from(formSubmissions).orderBy(desc(formSubmissions.createdAt));
  return rows.filter((row) => row.data.some((item) => typeof item.value === 'string' && item.value.trim().toLowerCase() === wanted));
}

/** The messages of one person, and the log of the emails to them */
export async function forget(email: string): Promise<number> {
  const rows = await messagesOf(email);
  await db.delete(emailLog).where(sql`lower(${emailLog.recipient}) = ${email.trim().toLowerCase()}`);
  return deleteSubmissions(rows.map((row) => row.id));
}

/** Delete what is older than the times of the settings */
export async function pruneSubmissions(now = new Date()): Promise<void> {
  const { retentionDays, spamDays } = await getFormSettings();
  for (const [days, spam] of [[retentionDays, false], [spamDays, true]] as const) {
    if (!days) continue;
    const rows = await db.select({ id: formSubmissions.id }).from(formSubmissions).where(and(
      spam ? eq(formSubmissions.status, 'spam') : ne(formSubmissions.status, 'spam'),
      lt(formSubmissions.createdAt, new Date(now.getTime() - days * 86_400_000)),
    ));
    await deleteSubmissions(rows.map((row) => row.id));
  }
}
