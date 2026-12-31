// Visitor accounts: sessions, CSRF tokens, registration, links sent by email, and what the admin does
// with them. Nothing here ever gives access to the admin: members have their own table and cookie

import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, count, desc, eq, gt, inArray, like, lt, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
  buildEntrySchema, DEFAULT_MEMBER_SETTINGS, memberSettingsSchema,
  type FieldDefinition, type MemberGroup, type MemberSettings, type MemberStatus, type MemberView,
} from '@pagepress/types';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { env } from './env.js';
import {
  entries, formSubmissions, memberGroupMembers, memberGroups, members, memberSessions, memberTokens, siteSettings,
} from './schema.js';
import { createToken, hashToken } from './tokens.js';
import { hashPassword, verifyPassword, validatePasswordStrength } from './password.js';
import { startAttempt, clearAttempts } from './login-throttle.js';
import { linkBase, sendEmail } from './email.js';
import { addJob, defineJob } from './jobs.js';
import { AppError, badRequest, conflict, notFound } from './errors.js';
import { hooks } from './hooks.js';
import { trashEntries, getEntry } from './entries.js';
import { siteOwner } from './member-entries.js';

export const MEMBER_COOKIE = 'pagepress_member';
const SESSION_DAYS = 30;
const LINK_MINUTES = 60;
const INVITE_DAYS = 7;
const MAIL_PAUSE_MS = 2 * 60_000;
const SETTINGS_KEY = 'members';
const MAIL_JOB = 'members.mail';
export const INVALID_LINK = 'This link is not valid any more';

export type MemberRow = typeof members.$inferSelect;

// ─── Settings ──────────────────────────────────────────────────────────

export async function getMemberSettings(): Promise<MemberSettings> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, SETTINGS_KEY));
  const parsed = memberSettingsSchema.safeParse({ ...DEFAULT_MEMBER_SETTINGS, ...(row?.value as object | undefined) });
  return parsed.success ? parsed.data : DEFAULT_MEMBER_SETTINGS;
}

export async function saveMemberSettings(value: MemberSettings): Promise<MemberSettings> {
  const updatedAt = new Date();
  await db.insert(siteSettings).values({ key: SETTINGS_KEY, value, updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt } });
  return value;
}

/** The profile fields with what was typed, checked like the fields of an entry */
export async function parseProfile(input: Record<string, unknown>, stored: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const { profileFields } = await getMemberSettings();
  const values: Record<string, unknown> = {};
  for (const field of profileFields) {
    const raw = input[`field_${field.key}`];
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (field.type === 'switch') values[field.key] = text !== '' && text !== 'no';
    else if (text !== '') values[field.key] = field.type === 'number' ? Number(text) : text;
  }
  const result = buildEntrySchema(profileFields as FieldDefinition[]).safeParse(values);
  if (!result.success) throw badRequest(result.error.issues[0]?.message ?? 'Check your details');
  const keys = new Set(profileFields.map((field) => field.key));
  // Values of fields that were removed are kept
  return { ...Object.fromEntries(Object.entries(stored).filter(([key]) => !keys.has(key))), ...result.data };
}

// ─── Sessions and CSRF ─────────────────────────────────────────────────

const cookieOptions = () => ({ httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' });

/** The token every change of a member must send. It belongs to one session */
export function csrfToken(sessionToken: string): string {
  return createHmac('sha256', `pagepress-member-csrf:${env.ENCRYPTION_KEY}`).update(sessionToken).digest('base64url');
}

export async function groupsOf(memberId: string): Promise<Array<{ id: string; name: string }>> {
  return db.select({ id: memberGroups.id, name: memberGroups.name }).from(memberGroupMembers)
    .innerJoin(memberGroups, eq(memberGroups.id, memberGroupMembers.groupId))
    .where(eq(memberGroupMembers.memberId, memberId));
}

const cache = new WeakMap<FastifyRequest, Promise<MemberInfo | null>>();

/** The member behind a request, or null. Only active accounts count */
export function memberOf(request: FastifyRequest): Promise<MemberInfo | null> {
  let found = cache.get(request);
  if (!found) {
    found = loadMember(request.cookies[MEMBER_COOKIE]);
    cache.set(request, found);
  }
  return found;
}

async function loadMember(token: string | undefined): Promise<MemberInfo | null> {
  if (!token) return null;
  const [row] = await db.select({ member: members }).from(memberSessions)
    .innerJoin(members, eq(members.id, memberSessions.memberId))
    .where(and(eq(memberSessions.id, hashToken(token)), gt(memberSessions.expiresAt, new Date()), eq(members.status, 'active')));
  if (!row) return null;
  const groups = await groupsOf(row.member.id);
  return {
    id: row.member.id, name: row.member.name, email: row.member.email, profile: row.member.profile,
    groupIds: groups.map((group) => group.id), groups: groups.map((group) => group.name), csrf: csrfToken(token),
  };
}

/** Whether the request carries the CSRF token of its session, in the header or the field `_csrf` */
export function csrfValid(request: FastifyRequest, member: MemberInfo, field?: unknown): boolean {
  const header = request.headers['x-pp-csrf'];
  const given = Buffer.from(typeof header === 'string' ? header : typeof field === 'string' ? field : '');
  const expected = Buffer.from(member.csrf);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function startSession(reply: FastifyReply, memberId: string): Promise<void> {
  const token = createToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await db.batch([
    db.delete(memberSessions).where(lt(memberSessions.expiresAt, now)),
    db.insert(memberSessions).values({ id: hashToken(token), memberId, expiresAt, createdAt: now }),
    db.update(members).set({ lastLoginAt: now }).where(eq(members.id, memberId)),
  ]);
  reply.setCookie(MEMBER_COOKIE, token, { ...cookieOptions(), expires: expiresAt });
}

export async function logout(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies[MEMBER_COOKIE];
  if (token) await db.delete(memberSessions).where(eq(memberSessions.id, hashToken(token)));
  reply.clearCookie(MEMBER_COOKIE, cookieOptions());
}

/** Compared against when there is no account, so that the time does not tell */
let dummyHash: Promise<string> | undefined;

export async function login(request: FastifyRequest, reply: FastifyReply, email: string, password: string): Promise<void> {
  const account = `member:${email.toLowerCase()}`;
  const wait = startAttempt(account, request.ip);
  if (wait > 0) throw new AppError(429, 'BAD_REQUEST', 'Too many attempts. Please try again later');
  const [row] = await db.select().from(members).where(eq(members.email, email.toLowerCase()));
  dummyHash ??= hashPassword(createToken());
  const right = await verifyPassword(password, row?.passwordHash ?? await dummyHash);
  if (!row || !right || row.status !== 'active') {
    throw new AppError(401, 'BAD_REQUEST', 'The email or password is wrong, or the account is not active yet');
  }
  clearAttempts(account, request.ip);
  await startSession(reply, row.id);
}

// ─── Links sent by email ───────────────────────────────────────────────

type TokenKind = typeof memberTokens.$inferSelect['kind'];

async function createMemberToken(kind: TokenKind, email: string, memberId: string | null, minutes = LINK_MINUTES, groupIds?: string[]): Promise<string> {
  const token = createToken();
  const now = new Date();
  await db.batch([
    // An older link stops working
    db.delete(memberTokens).where(and(eq(memberTokens.kind, kind), memberId ? eq(memberTokens.memberId, memberId) : eq(memberTokens.email, email))),
    db.insert(memberTokens).values({
      id: hashToken(token), kind, email, memberId, groupIds: groupIds ?? null,
      expiresAt: new Date(now.getTime() + minutes * 60_000), createdAt: now,
    }),
  ]);
  return token;
}

export async function findToken(token: string, kind: TokenKind) {
  const [found] = await db.select().from(memberTokens)
    .where(and(eq(memberTokens.id, hashToken(token)), eq(memberTokens.kind, kind), gt(memberTokens.expiresAt, new Date())));
  return found ?? null;
}

async function baseFor(origin: string): Promise<string> {
  const base = await linkBase(origin);
  if (!base) throw new Error('No email was sent: set the Site URL in the settings');
  return base;
}

/**
 * Confirmation and reset are queued, so that the answer and its time are the same whether the
 * address has an account or not
 */
async function queueMail(kind: 'register' | 'reset', email: string, origin: string): Promise<void> {
  await addJob(MAIL_JOB, { kind, email, origin }, { uniqueKey: `member-${kind}:${hashToken(email)}` });
}

async function sendMail(payload: unknown): Promise<void> {
  const { kind, email, origin } = payload as { kind: 'register' | 'reset'; email: string; origin: string };
  const [member] = await db.select().from(members).where(eq(members.email, email));
  if (!member || member.status === 'blocked') return;
  const tokenKind: TokenKind = kind === 'register' && member.status === 'pending_email' ? 'confirm' : 'reset';
  const [recent] = await db.select({ id: memberTokens.id }).from(memberTokens).where(and(
    eq(memberTokens.memberId, member.id), eq(memberTokens.kind, tokenKind), gt(memberTokens.createdAt, new Date(Date.now() - MAIL_PAUSE_MS)),
  ));
  if (recent) return;
  const base = await baseFor(origin);
  const token = await createMemberToken(tokenKind, member.email, member.id);
  await sendEmail({
    to: member.email,
    template: tokenKind === 'confirm' ? 'memberConfirm' : 'memberReset',
    data: { username: member.name, link: `${base}/pp-account/${tokenKind === 'confirm' ? 'confirm' : 'reset'}?token=${token}` },
  });
}

export function defineMemberJobs(): void {
  defineJob(MAIL_JOB, { handler: sendMail });
}

function assertPassword(password: string): void {
  const strength = validatePasswordStrength(password);
  if (!strength.valid) throw badRequest(strength.errors[0]!);
}

export interface Registration {
  name: string;
  email: string;
  password: string;
  invite?: string;
  fields: Record<string, unknown>;
}

/** Returns what the visitor is told */
export async function register(input: Registration, origin: string): Promise<'check-mail' | 'registered'> {
  const settings = await getMemberSettings();
  const invite = input.invite ? await findToken(input.invite, 'invite') : null;
  if (input.invite && !invite) throw badRequest(INVALID_LINK);
  if (settings.registration === 'closed' && !invite) throw badRequest('Registration is closed');
  if (settings.registration === 'invite' && !invite) throw badRequest('You need an invitation to register');
  assertPassword(input.password);
  const profile = await parseProfile(input.fields);
  const email = (invite?.email ?? input.email).toLowerCase();
  const passwordHash = await hashPassword(input.password);
  const [existing] = await db.select({ id: members.id }).from(members).where(eq(members.email, email));

  if (!existing) {
    const id = randomUUID();
    const groups = invite?.groupIds?.length
      ? await db.select({ id: memberGroups.id }).from(memberGroups).where(inArray(memberGroups.id, invite.groupIds))
      : [];
    await db.batch([
      db.insert(members).values({
        id, email, name: input.name, passwordHash, profile, createdAt: new Date(),
        // The invitation reached the address, so it needs no confirmation
        status: invite ? 'active' : 'pending_email',
      }),
      ...groups.map((group) => db.insert(memberGroupMembers).values({ memberId: id, groupId: group.id })),
      ...(invite ? [db.delete(memberTokens).where(eq(memberTokens.id, invite.id))] : []),
    ]);
  } else if (invite) {
    throw conflict('There is already an account with this address. Log in instead');
  }
  if (invite) return 'registered';
  // The same answer for an address that has an account: it gets a mail that says nothing to others
  await queueMail('register', email, origin);
  return 'check-mail';
}

export async function confirmRegistration(token: string): Promise<MemberStatus> {
  const found = await findToken(token, 'confirm');
  if (!found?.memberId) throw badRequest(INVALID_LINK);
  const status: MemberStatus = (await getMemberSettings()).registration === 'approval' ? 'pending_approval' : 'active';
  await db.batch([
    db.update(members).set({ status }).where(and(eq(members.id, found.memberId), eq(members.status, 'pending_email'))),
    db.delete(memberTokens).where(eq(memberTokens.id, found.id)),
  ]);
  return status;
}

export async function requestReset(email: string, origin: string): Promise<void> {
  await queueMail('reset', email.toLowerCase(), origin);
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const found = await findToken(token, 'reset');
  if (!found?.memberId) throw badRequest(INVALID_LINK);
  assertPassword(password);
  const passwordHash = await hashPassword(password);
  const [updated] = await db.batch([
    // The reset link reached the address, so it is confirmed as well
    db.update(members).set({ passwordHash, status: sql`CASE WHEN status = 'pending_email' THEN 'active' ELSE status END` })
      .where(and(eq(members.id, found.memberId), sql`EXISTS (SELECT 1 FROM ${memberTokens} WHERE id = ${found.id})`)),
    db.delete(memberSessions).where(eq(memberSessions.memberId, found.memberId)),
    db.delete(memberTokens).where(eq(memberTokens.memberId, found.memberId)),
  ]);
  if (updated.rowsAffected === 0) throw badRequest(INVALID_LINK);
}

async function requirePassword(id: string, password: string, ip: string): Promise<MemberRow> {
  const [row] = await db.select().from(members).where(eq(members.id, id));
  if (!row) throw notFound('Account not found');
  if (startAttempt(`member:${row.email}`, ip) > 0) throw new AppError(429, 'BAD_REQUEST', 'Too many attempts. Please try again later');
  if (!await verifyPassword(password, row.passwordHash)) throw badRequest('The password is wrong');
  clearAttempts(`member:${row.email}`, ip);
  return row;
}

export async function updateProfile(member: MemberInfo, name: string, fields: Record<string, unknown>): Promise<void> {
  await db.update(members).set({ name, profile: await parseProfile(fields, member.profile) }).where(eq(members.id, member.id));
}

export async function changePassword(member: MemberInfo, current: string, next: string, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requirePassword(member.id, current, request.ip);
  assertPassword(next);
  await db.batch([
    db.update(members).set({ passwordHash: await hashPassword(next) }).where(eq(members.id, member.id)),
    db.delete(memberSessions).where(eq(memberSessions.memberId, member.id)),
    db.delete(memberTokens).where(eq(memberTokens.memberId, member.id)),
  ]);
  await startSession(reply, member.id);
}

export async function requestEmailChange(member: MemberInfo, email: string, password: string, ip: string, origin: string): Promise<void> {
  await requirePassword(member.id, password, ip);
  const address = email.toLowerCase();
  if (address === member.email) return;
  const [taken] = await db.select({ id: members.id }).from(members).where(eq(members.email, address));
  // Nothing is said about other accounts
  if (!taken) {
    const token = await createMemberToken('email', address, member.id);
    await sendEmail({
      to: address, template: 'memberEmail',
      data: { username: member.name, email: address, link: `${await baseFor(origin)}/pp-account/confirm-email?token=${token}` },
    });
  }
  await sendEmail({ to: member.email, template: 'emailChanged', data: { username: member.name, email: address } });
}

export async function confirmEmailChange(token: string): Promise<void> {
  const found = await findToken(token, 'email');
  if (!found?.memberId) throw badRequest(INVALID_LINK);
  const [taken] = await db.select({ id: members.id }).from(members).where(eq(members.email, found.email));
  if (taken) throw conflict('This address cannot be used');
  await db.batch([
    db.update(members).set({ email: found.email }).where(eq(members.id, found.memberId)),
    db.delete(memberTokens).where(eq(memberTokens.memberId, found.memberId)),
  ]);
}

// ─── Deleting and exporting ────────────────────────────────────────────

/**
 * Remove an account. Its entries stay without an owner, unless `everything` is asked for: then they go
 * to the trash and messages from the address are deleted
 */
export async function deleteMember(id: string, everything: boolean, ip?: string): Promise<void> {
  const [row] = await db.select().from(members).where(eq(members.id, id));
  if (!row) throw notFound('Member not found');
  if (everything) {
    const owned = await db.select({ id: entries.id }).from(entries).where(and(eq(entries.memberId, id), sql`${entries.deletedAt} IS NULL`));
    await trashEntries(await Promise.all(owned.map((entry) => getEntry(entry.id))), { user: await siteOwner(), ip: ip ?? '' });
  }
  const messages = everything ? await messagesOf(row.email) : [];
  await db.batch([
    db.update(entries).set({ memberId: null }).where(eq(entries.memberId, id)),
    db.delete(memberGroupMembers).where(eq(memberGroupMembers.memberId, id)),
    db.delete(memberSessions).where(eq(memberSessions.memberId, id)),
    db.delete(memberTokens).where(or(eq(memberTokens.memberId, id), eq(memberTokens.email, row.email))),
    db.delete(members).where(eq(members.id, id)),
    ...(messages.length ? [db.delete(formSubmissions).where(inArray(formSubmissions.id, messages.map((one) => one.id)))] : []),
  ]);
  await hooks.actions.emit('member.deleted', { id, email: row.email, everything });
}

export async function deleteOwnAccount(member: MemberInfo, password: string, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requirePassword(member.id, password, request.ip);
  await deleteMember(member.id, false, request.ip);
  reply.clearCookie(MEMBER_COOKIE, cookieOptions());
}

async function messagesOf(email: string) {
  const found = await db.select().from(formSubmissions).where(like(sql`CAST(${formSubmissions.data} AS TEXT)`, `%${email}%`));
  return found.filter((row) => row.data.some((item) => item.type === 'email' && String(item.value).toLowerCase() === email));
}

export async function exportMember(id: string): Promise<Record<string, unknown>> {
  const [row] = await db.select().from(members).where(eq(members.id, id));
  if (!row) throw notFound('Member not found');
  const owned = await db.select().from(entries).where(eq(entries.memberId, id));
  return hooks.filters.apply('member.export', {
    account: {
      id: row.id, email: row.email, name: row.name, status: row.status, profile: row.profile,
      createdAt: row.createdAt, lastLoginAt: row.lastLoginAt,
    },
    groups: (await groupsOf(id)).map((group) => group.name),
    entries: owned.map((entry) => ({ id: entry.id, title: entry.title, data: entry.data, createdAt: entry.createdAt })),
    messages: (await messagesOf(row.email)).map((one) => ({ form: one.formName, data: one.data, createdAt: one.createdAt })),
  }, { id, email: row.email });
}

// ─── Admin ─────────────────────────────────────────────────────────────

export async function toView(rows: MemberRow[]): Promise<MemberView[]> {
  const links = rows.length
    ? await db.select().from(memberGroupMembers).where(inArray(memberGroupMembers.memberId, rows.map((row) => row.id)))
    : [];
  return rows.map((row) => ({
    id: row.id, email: row.email, name: row.name, status: row.status, profile: row.profile,
    groups: links.filter((link) => link.memberId === row.id).map((link) => link.groupId),
    createdAt: row.createdAt.toISOString(), lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
  }));
}

export async function listMembers(query: { search?: string; status?: MemberStatus; page: number; limit: number }) {
  const term = query.search ? `%${query.search.replace(/[\\%_]/g, '\\$&')}%` : null;
  const where = and(
    term ? or(sql`${members.email} LIKE ${term} ESCAPE '\\'`, sql`${members.name} LIKE ${term} ESCAPE '\\'`) : undefined,
    query.status ? eq(members.status, query.status) : undefined,
  );
  const [{ total } = { total: 0 }] = await db.select({ total: count() }).from(members).where(where);
  const rows = await db.select().from(members).where(where).orderBy(desc(members.createdAt))
    .limit(query.limit).offset((query.page - 1) * query.limit);
  return { members: await toView(rows), total, totalPages: Math.ceil(total / query.limit) };
}

export async function changeMember(id: string, change: { status?: 'active' | 'blocked'; groups?: string[] }, origin: string): Promise<MemberView> {
  const [row] = await db.select().from(members).where(eq(members.id, id));
  if (!row) throw notFound('Member not found');
  const statements: BatchItem<'sqlite'>[] = [];
  if (change.status) {
    statements.push(db.update(members).set({ status: change.status }).where(eq(members.id, id)));
    // A blocked account is logged out at once
    if (change.status === 'blocked') statements.push(db.delete(memberSessions).where(eq(memberSessions.memberId, id)));
  }
  if (change.groups) {
    const found = change.groups.length
      ? await db.select({ id: memberGroups.id }).from(memberGroups).where(inArray(memberGroups.id, change.groups))
      : [];
    statements.push(db.delete(memberGroupMembers).where(eq(memberGroupMembers.memberId, id)),
      ...found.map((group) => db.insert(memberGroupMembers).values({ memberId: id, groupId: group.id })));
  }
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
  if (change.status === 'active' && row.status === 'pending_approval') {
    const base = await linkBase(origin);
    if (base) {
      await sendEmail({
        to: row.email, template: 'memberApproved',
        data: { username: row.name, link: `${base}${(await getMemberSettings()).loginPath}` },
      });
    }
  }
  const [updated] = await db.select().from(members).where(eq(members.id, id));
  return (await toView([updated!]))[0]!;
}

export async function inviteMember(email: string, groups: string[], origin: string): Promise<void> {
  const address = email.toLowerCase();
  const [taken] = await db.select({ id: members.id }).from(members).where(eq(members.email, address));
  if (taken) throw conflict('There is already a member with this address');
  const base = await linkBase(origin);
  if (!base) throw badRequest('Set the Site URL in the settings, so that the invitation can be sent');
  const token = await createMemberToken('invite', address, null, INVITE_DAYS * 24 * 60, groups);
  await sendEmail({ to: address, template: 'memberInvite', data: { link: `${base}/pp-account/register?invite=${token}` } });
}

export async function listGroups(): Promise<MemberGroup[]> {
  return db.select({
    id: memberGroups.id, name: memberGroups.name,
    members: sql<number>`(SELECT count(*) FROM member_group_members WHERE group_id = member_groups.id)`.mapWith(Number),
  }).from(memberGroups).orderBy(asc(memberGroups.name));
}

export async function createGroup(name: string): Promise<{ id: string; name: string }> {
  const [taken] = await db.select({ id: memberGroups.id }).from(memberGroups).where(eq(memberGroups.name, name));
  if (taken) throw conflict('There is already a group with this name');
  const group = { id: randomUUID(), name };
  await db.insert(memberGroups).values(group);
  return group;
}

export async function deleteGroup(id: string): Promise<void> {
  // Rules that name the group let nobody in from now on
  await db.batch([
    db.delete(memberGroupMembers).where(eq(memberGroupMembers.groupId, id)),
    db.delete(memberGroups).where(eq(memberGroups.id, id)),
  ]);
}
