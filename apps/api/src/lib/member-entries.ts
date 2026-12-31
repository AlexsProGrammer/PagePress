// Entries that members create, change and delete from the public site. The rules of the content type
// say who may, and which fields. The owner is always set here, never by the browser

import { and, count, eq, gte, sql } from 'drizzle-orm';
import { MEMBER_FIELD_TYPES, type ContentType, type FieldDefinition, type SafeUser } from '@pagepress/types';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { entries, users } from './schema.js';
import { createEntry, getEntry, hookEntry, parseData, trashEntries, type LoadedEntry } from './entries.js';
import { getType } from './content-types.js';
import { entryVisible, mayAct } from './access.js';
import { resolveRole } from './permissions.js';
import { indexStatements } from './entry-index.js';
import type { PageActor } from './page-service.js';
import { runBatch } from './page-paths.js';
import { hooks } from './hooks.js';
import { AppError, badRequest, forbidden, notFound } from './errors.js';
import { defaultValues } from '@pagepress/types';

export type MemberValues = Readonly<Record<string, string | boolean | number>>;

/** Entries of members have an author in the admin: the owner of the site */
export async function siteOwner(): Promise<PageActor> {
  const [user] = await db.select({
    id: users.id, username: users.username, email: users.email, role: users.role, roleId: users.roleId, createdAt: users.createdAt,
  }).from(users).orderBy(sql`CASE ${users.role} WHEN 'super_admin' THEN 0 ELSE 1 END`, users.createdAt).limit(1);
  if (!user) throw notFound('The site is not set up');
  return { ...user as SafeUser, ...await resolveRole(user) };
}

export function writableFields(type: ContentType): FieldDefinition[] {
  const writable = new Set(type.settings.access?.writable ?? []);
  return type.fields.filter((field) => writable.has(field.key) && !field.multiple && MEMBER_FIELD_TYPES.includes(field.type));
}

/** Values as the fields store them. Anything the member may not write refuses the whole request */
function accept(type: ContentType, values: MemberValues): { title?: string; data: Record<string, unknown> } {
  const fields = new Map(writableFields(type).map((field) => [field.key, field]));
  const data: Record<string, unknown> = {};
  let title: string | undefined;
  for (const [key, value] of Object.entries(values)) {
    if (key === 'title' && type.settings.access?.writable.includes('title')) {
      title = String(value).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
      continue;
    }
    const field = fields.get(key);
    if (!field) throw forbidden(`You may not set "${key}"`);
    if (field.type === 'number') data[key] = value === '' ? '' : Number(value);
    else if (field.type === 'switch') data[key] = value === true || value === 'yes' || value === 'true' || value === 'on';
    else data[key] = String(value);
  }
  return { title, data };
}

/** An entry of the type that the member can see. Everything else does not exist for them */
export async function ownVisible(member: MemberInfo, typeSlug: string, id: string): Promise<{ type: ContentType; entry: LoadedEntry }> {
  const type = await getType(typeSlug);
  const entry = await getEntry(id).catch(() => null);
  if (!entry || entry.typeId !== type.id || entry.deletedAt || !entryVisible(type, entry, { member })) {
    throw notFound('Entry not found');
  }
  return { type, entry };
}

async function createdSince(memberId: string, typeId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(entries).where(and(
    eq(entries.memberId, memberId), eq(entries.typeId, typeId), gte(entries.createdAt, new Date(Date.now() - 3_600_000)),
  ));
  return row?.n ?? 0;
}

/** One at a time per member, so that requests sent together cannot pass the limit */
const queues = new Map<string, Promise<unknown>>();

export function memberCreate(member: MemberInfo, typeSlug: string, values: MemberValues): Promise<LoadedEntry> {
  const run = async () => {
    const type = await getType(typeSlug);
    if (!mayAct(type, 'create', member)) throw forbidden('You may not create this');
    const access = type.settings.access!;
    const { title, data } = accept(type, values);
    if (await createdSince(member.id, type.id) >= access.limitPerHour) {
      throw new AppError(429, 'BAD_REQUEST', 'Too many new entries. Please try again later');
    }
    if (title === '') throw badRequest('A title is required');
    return createEntry(await siteOwner(), type, {
      title: title ?? `${type.name} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
      data: { ...defaultValues(type.fields), ...data },
      published: access.publish,
      memberId: member.id,
    });
  };
  const next = (queues.get(member.id) ?? Promise.resolve()).then(run, run);
  queues.set(member.id, next.catch(() => undefined));
  return next;
}

export async function memberUpdate(member: MemberInfo, typeSlug: string, id: string, values: MemberValues): Promise<LoadedEntry> {
  const { type, entry } = await ownVisible(member, typeSlug, id);
  if (!mayAct(type, 'update', member, entry.memberId)) throw forbidden('You may not change this');
  const { title, data } = accept(type, values);
  if (title === '') throw badRequest('A title is required');
  const stored = parseData(type.fields, { ...entry.data, ...data }, entry.data, !entry.published);
  // Work of the team that is not published yet keeps its values, apart from the ones sent now
  const draft = entry.draftData ? parseData(type.fields, { ...entry.draftData, ...data }, entry.draftData, true) : null;
  const results = await runBatch([
    db.update(entries).set({
      data: stored, draftData: draft, version: entry.version + 1, updatedAt: new Date(),
      ...(title !== undefined && { title }),
    }).where(and(eq(entries.id, id), eq(entries.version, entry.version))),
    ...indexStatements(type.fields, id, draft ?? stored),
  ]);
  if ((results[0] as { rowsAffected: number }).rowsAffected === 0) throw new AppError(409, 'CONFLICT', 'It was changed meanwhile. Try again');
  const saved = await getEntry(id);
  await hooks.actions.emit('entry.saved', { entry: hookEntry(saved), user: await siteOwner(), reason: 'update' });
  return saved;
}

export async function memberDelete(member: MemberInfo, typeSlug: string, id: string, ip: string): Promise<void> {
  const { type, entry } = await ownVisible(member, typeSlug, id);
  if (!mayAct(type, 'delete', member, entry.memberId)) throw forbidden('You may not delete this');
  await trashEntries([entry], { user: await siteOwner(), ip });
}
