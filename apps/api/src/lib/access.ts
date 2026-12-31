// Who may see and change what. Everything about content that is not for everyone is decided here,
// for pages, entries and media. No rule for writing means nobody

import { and, eq, isNull, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { contentPermission, type Access, type ContentAction, type ContentType, type DataRule } from '@pagepress/types';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import { entries, pages } from './schema.js';

/** Who is looking: a member, a user of the admin, or neither */
export interface Audience {
  member?: MemberInfo | null;
  /** The permissions of a logged-in user of the admin. They see what they may read there */
  permissions?: readonly string[];
}

export const PUBLIC: Audience = {};

export const audienceOf = (context: { member?: MemberInfo | null; viewer?: object | null }): Audience => ({
  member: context.member ?? null,
  permissions: (context.viewer as { permissions?: readonly string[] } | null | undefined)?.permissions ?? [],
});

export const staffMay = (audience: Audience, permission: string) => !!audience.permissions?.includes(permission);
const staffReads = (audience: Audience, type: string) => staffMay(audience, contentPermission(type, 'read'));

const inAny = (member: MemberInfo, groups: readonly string[]) => member.groupIds.some((id) => groups.includes(id));

/** The "who can see this" of one page, entry or file */
export function allows(access: Access | null | undefined, audience: Audience): boolean {
  if (!access) return true;
  const { member } = audience;
  if (!member) return false;
  if (access.who === 'members') return true;
  return access.who === 'groups' && inAny(member, access.groups ?? []);
}

/** A rule of a content type. `ownerId` is the owner of the entry that is asked about */
export function ruleAllows(rule: DataRule | undefined, member: MemberInfo | null | undefined, ownerId?: string | null): boolean {
  switch (rule?.who) {
    case 'everyone': return true;
    case 'members': return !!member;
    case 'group': return !!member && !!rule.group && member.groupIds.includes(rule.group);
    case 'owner': return !!member && !!ownerId && ownerId === member.id;
    default: return false;
  }
}

/** Without a rule, published entries are for everyone */
export const readRule = (type: ContentType): DataRule => type.settings.access?.read ?? { who: 'everyone' };

export function mayAct(type: ContentType, action: Exclude<ContentAction, 'publish' | 'read'>, member: MemberInfo | null, ownerId?: string | null): boolean {
  return !!member && ruleAllows(type.settings.access?.[action], member, ownerId);
}

export function entryVisible(
  type: ContentType, entry: { access?: Access | null; memberId?: string | null }, audience: Audience,
): boolean {
  if (staffReads(audience, type.slug)) return true;
  return ruleAllows(readRule(type), audience.member, entry.memberId) && allows(entry.access, audience);
}

/** Whether anyone without an account can see entries of this type at all */
export const typeIsPublic = (type: ContentType) => readRule(type).who === 'everyone';

/** Whether this audience could see some entry of the type, for archives and lists */
export function typeReadable(type: ContentType, audience: Audience): boolean {
  if (staffReads(audience, type.slug)) return true;
  const rule = readRule(type);
  if (rule.who === 'owner') return !!audience.member;
  return ruleAllows(rule, audience.member);
}

// ─── The same as SQL, for lists ────────────────────────────────────────

function accessSql(column: AnyColumn, audience: Audience): SQL {
  const { member } = audience;
  if (!member) return isNull(column);
  const groups = member.groupIds.length
    ? sql`EXISTS (SELECT 1 FROM json_each(${column}, '$.groups') AS g WHERE g.value IN (${sql.join(member.groupIds.map((id) => sql`${id}`), sql`, `)}))`
    : sql`0`;
  return or(isNull(column), sql`json_extract(${column}, '$.who') = 'members'`,
    and(sql`json_extract(${column}, '$.who') = 'groups'`, groups))!;
}

export function pageAccessSql(audience: Audience): SQL | undefined {
  return staffMay(audience, 'pages.read') ? undefined : accessSql(pages.access, audience);
}

/** The entries of these types that the audience may see */
export function entryAccessSql(types: readonly ContentType[], audience: Audience): SQL {
  const parts = types.map((type): SQL => {
    const ofType = eq(entries.typeId, type.id);
    if (staffReads(audience, type.slug)) return ofType;
    const rule = readRule(type);
    const rest = accessSql(entries.access, audience);
    if (rule.who === 'owner') return audience.member ? and(ofType, eq(entries.memberId, audience.member.id), rest)! : sql`0`;
    return ruleAllows(rule, audience.member) ? and(ofType, rest)! : sql`0`;
  });
  return parts.length ? or(...parts)! : sql`0`;
}
