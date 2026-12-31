// Visitor accounts ("members"), who may see content, and what members may do with entries.
// Members are not admin users: own table, own sessions, own cookie

import { z } from 'zod';
import type { FieldDefinition, FieldType } from './content.js';

export const MEMBER_STATUSES = ['pending_email', 'pending_approval', 'active', 'blocked'] as const;
export type MemberStatus = typeof MEMBER_STATUSES[number];

export const REGISTRATION_MODES = ['closed', 'invite', 'approval', 'open'] as const;
export type RegistrationMode = typeof REGISTRATION_MODES[number];

// ─── Who can see this ──────────────────────────────────────────────────

/** No value at all means everyone */
export const accessSchema = z.strictObject({
  who: z.enum(['members', 'groups']),
  /** Group IDs, for `groups`. An empty list lets nobody in */
  groups: z.array(z.string().min(1).max(100)).max(50).default([]),
});
export type Access = z.infer<typeof accessSchema>;

// ─── Rules of a content type ───────────────────────────────────────────

export const DATA_WHO = ['nobody', 'everyone', 'members', 'group', 'owner'] as const;
export type DataWho = typeof DATA_WHO[number];

export const dataRuleSchema = z.strictObject({
  who: z.enum(DATA_WHO),
  /** The group ID, for `group` */
  group: z.string().max(100).optional(),
});
export type DataRule = z.infer<typeof dataRuleSchema>;

/** Field types a member can fill in with a form */
export const MEMBER_FIELD_TYPES: readonly FieldType[] = ['text', 'longtext', 'number', 'switch', 'date', 'select'];

export const dataAccessSchema = z.strictObject({
  /** Without a rule entries are public, as they were before there were members */
  read: dataRuleSchema.optional(),
  /** Without a rule nobody */
  create: dataRuleSchema.optional(),
  update: dataRuleSchema.optional(),
  delete: dataRuleSchema.optional(),
  /** The fields members may write, `title` among them. Everything else is refused */
  writable: z.array(z.string().max(40)).max(100).default([]),
  /** Entries made by members are published at once. Otherwise they wait as drafts */
  publish: z.boolean().default(false),
  /** New entries per member and hour */
  limitPerHour: z.number().int().min(1).max(1000).default(20),
});
export type DataAccess = z.infer<typeof dataAccessSchema>;

// ─── Settings ──────────────────────────────────────────────────────────

const profileFieldSchema = z.strictObject({
  id: z.string().min(1).max(60),
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  type: z.enum(['text', 'longtext', 'number', 'switch', 'date', 'select']),
  label: z.string().min(1).max(100),
  required: z.boolean().optional(),
  options: z.array(z.strictObject({ value: z.string().min(1).max(100), label: z.string().min(1).max(100) })).max(100).optional(),
});

const localPath = z.string().max(200).regex(/^\/(?![/\\])[\w\-./]*$/, 'Use an address of this site, such as /login');

export const memberSettingsSchema = z.strictObject({
  registration: z.enum(REGISTRATION_MODES),
  /** Where protected pages send visitors to */
  loginPath: localPath,
  /** Where members go after logging in without a page to go back to */
  afterLoginPath: localPath,
  profileFields: z.array(profileFieldSchema).max(20)
    .refine((fields) => new Set(fields.map((field) => field.key)).size === fields.length, 'Every field needs its own key'),
});
export type MemberSettings = z.infer<typeof memberSettingsSchema>;

export const DEFAULT_MEMBER_SETTINGS: MemberSettings = {
  registration: 'closed', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [],
};

export type ProfileField = Pick<FieldDefinition, 'id' | 'key' | 'type' | 'label' | 'required' | 'options'>;

export interface MemberGroup {
  id: string;
  name: string;
  members: number;
}

export interface MemberView {
  id: string;
  email: string;
  name: string;
  status: MemberStatus;
  groups: string[];
  profile: Record<string, unknown>;
  createdAt: string;
  lastLoginAt: string | null;
}
