// The file that moves or copies a site, and template packages: the same format. It is written by
// anybody who likes, so every part of it is checked again when it is imported

import { z } from 'zod';
import { contentTypeInputSchema } from './content.js';
import { accessSchema, type Access } from './members.js';

export const SITE_FORMAT = 'pagepress-site';
export const SITE_FORMAT_VERSION = 1;

export const TRANSFER_PARTS = ['pages', 'templates', 'sections', 'globals', 'types', 'entries', 'classes', 'theme', 'menus', 'media', 'settings', 'redirects'] as const;
export type TransferPart = typeof TRANSFER_PARTS[number];

/** A selection that is a template package */
export const TEMPLATE_PACKAGE_PARTS: readonly TransferPart[] = ['templates', 'sections', 'globals', 'classes', 'media'];

const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const name = z.string().min(1).max(255);
const content = z.record(z.string(), z.unknown()).nullable();
const access = accessSchema.nullable().default(null) as z.ZodType<Access | null, Access | null | undefined>;
/** Left out for the main language and in files of earlier versions */
const language = { locale: z.string().max(10).default(''), translationGroup: id.nullable().default(null) };
const list = <T extends z.ZodType>(item: T) => z.array(item).max(20_000).default([]);

export const siteFileSchema = z.strictObject({
  format: z.literal(SITE_FORMAT),
  version: z.literal(SITE_FORMAT_VERSION),
  /** Says which installation the file is from, so that a second import finds what the first one made */
  source: id,
  exportedAt: z.string().max(40),
  media: list(z.strictObject({
    id, filename: z.string().regex(/^[A-Za-z0-9_-]{1,100}\.[a-z0-9]{2,5}$/), originalName: name, title: z.string().max(200).nullable(),
    altText: z.string().max(500).nullable(), access, focalPoint: z.strictObject({ x: z.number(), y: z.number() }).nullable(),
  })),
  classes: list(z.strictObject({ id, name, label: name, category: z.string().max(40), styling: z.record(z.string(), z.unknown()) })),
  globals: list(z.strictObject({ id, ...language, title: name, contentJson: z.record(z.string(), z.unknown()), draftJson: content })),
  sections: list(z.strictObject({ id, name, description: z.string().max(1000).nullable(), category: z.string().max(40), contentJson: z.record(z.string(), z.unknown()) })),
  types: list(contentTypeInputSchema.extend({ id })),
  taxonomies: list(z.strictObject({
    id, slug: name, name,
    terms: z.array(z.strictObject({ id, ...language, name, slug: name, parentId: id.nullable() })).max(5000),
  })),
  entries: list(z.strictObject({
    id, ...language, type: z.string().max(40), title: name, slug: name, data: z.record(z.string(), z.unknown()), draftData: content,
    contentJson: content, draftJson: content, settings: content, published: z.boolean(), access, termIds: z.array(id).max(100),
  })),
  /** Pages and templates */
  pages: list(z.strictObject({
    id, ...language, title: name, slug: name, type: z.enum(['page', 'template']), templateType: z.string().max(40).nullable(), parentId: id.nullable(),
    contentJson: content, draftJson: content, settings: content, published: z.boolean(), isHomepage: z.boolean(), access,
    conditions: z.unknown().nullable(),
  })),
  menus: list(z.strictObject({ id, ...language, name, items: z.array(z.unknown()).max(200) })),
  redirects: list(z.strictObject({ fromPath: z.string().max(300), toPath: z.string().max(300), status: z.union([z.literal(301), z.literal(302)]) })),
  theme: z.record(z.string(), z.unknown()).nullable().default(null),
  settings: z.record(z.string(), z.unknown()).nullable().default(null),
});
export type SiteFile = z.output<typeof siteFileSchema>;

export const CONFLICT_CHOICES = ['skip', 'replace', 'both'] as const;
export type ConflictChoice = typeof CONFLICT_CHOICES[number];

/** `changed`: made by an earlier import of the same source. `conflict`: only the name is the same */
export type TransferStatus = 'new' | 'unchanged' | 'changed' | 'conflict' | 'blocked';

export interface TransferItem {
  /** `<kind>:<id in the file>`, to choose for one item */
  key: string;
  kind: string;
  title: string;
  status: TransferStatus;
  reason?: string;
}

export interface TransferReport {
  items: TransferItem[];
  counts: Record<TransferStatus, number>;
  /** What the person should know before they import */
  notes: string[];
}

export interface TransferResult extends TransferReport {
  created: number;
  replaced: number;
  skipped: number;
}
