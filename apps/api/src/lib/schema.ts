// PagePress v0.0.36 - 2026-12-30
// Change the schema here, then run `pnpm db:generate` to create the migration

import { sqliteTable, text, integer, real, index, uniqueIndex, type AnySQLiteColumn, primaryKey } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import {
  CONSENT_CATEGORIES, REVISION_KINDS, type ContentTypeSettings, type FieldDefinition, SCRIPT_LOADING, SCRIPT_POSITIONS, SCRIPT_TYPES, type ScriptConditions, type ScriptInput, TEMPLATE_KINDS, type TemplateConditions, MENU_ITEM_TYPES, type VisibilityRules, SUBMISSION_STATUSES, type SubmissionValue, type Access, MEMBER_STATUSES, type WebhookEvent,
} from '@pagepress/types';

/**
 * Roles table - Custom roles with JSON permissions
 */
export const roles = sqliteTable('roles', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  permissions: text('permissions', { mode: 'json' }).$type<Record<string, boolean>>().notNull(),
  isSystem: integer('is_system', { mode: 'boolean' }).default(false).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

/**
 * Users table - Stores admin and editor accounts
 */
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['super_admin', 'admin', 'editor', 'viewer'] }).default('editor').notNull(),
  roleId: text('role_id').references(() => roles.id, { onDelete: 'set null' }),
  avatarUrl: text('avatar_url'),
  /** The language of the admin for this user */
  adminLanguage: text('admin_language'),
  failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
  lockedAt: integer('locked_at', { mode: 'timestamp' }),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

/**
 * Sessions table - Stores user authentication sessions
 */
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_sessions_user_id').on(table.userId),
  index('idx_sessions_expires_at').on(table.expiresAt),
]);

/**
 * Pages table - Stores page content and metadata
 */
export const pages = sqliteTable('pages', {
  id: text('id').primaryKey(),
  /** Who can see it. NULL means everyone */
  access: text('access', { mode: 'json' }).$type<Access>(),
  title: text('title').notNull(),
  slug: text('slug').notNull(),
  /** The published content, which the public renderer reads */
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>(),
  /** Work in progress. NULL means there are no unpublished changes */
  draftJson: text('draft_json', { mode: 'json' }).$type<Record<string, unknown>>(),
  /** Goes up whenever the draft changes, to detect two people editing at once */
  version: integer('version').default(1).notNull(),
  /** Who changed the draft last. Not a foreign key, it only names them in a conflict */
  draftSavedBy: text('draft_saved_by'),
  draftSavedAt: integer('draft_saved_at', { mode: 'timestamp' }),
  /** Last time the page went live */
  publishedAt: integer('published_at', { mode: 'timestamp' }),
  published: integer('published', { mode: 'boolean' }).default(false).notNull(),
  /** Empty for the main language */
  locale: text('locale').notNull().default(''),
  /** Shared by the translations of one thing: the ID of the first of them. NULL while there is only one */
  translationGroup: text('translation_group'),
  /** The version of the original that this translation was made from */
  sourceVersion: integer('source_version'),
  isHomepage: integer('is_homepage', { mode: 'boolean' }).default(false).notNull(),
  type: text('type', { enum: ['page', 'template'] }).default('page').notNull(),
  /** The page above this one. Only pages have a parent, and a parent with children cannot be deleted */
  parentId: text('parent_id').references((): AnySQLiteColumn => pages.id),
  /**
   * The public address, such as `/services/web-design`. NULL for templates. Kept in step by lib/page-paths.ts,
   * which is the only code that writes it
   */
  path: text('path'),
  templateType: text('template_type', { enum: TEMPLATE_KINDS }),
  /** Where a header, footer or entry template is used. NULL means the whole site */
  conditions: text('conditions', { mode: 'json' }).$type<TemplateConditions>(),
  authorId: text('author_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  /** When the page goes live by itself. Kept by lib/scheduling.ts, cleared by publishing and trashing */
  scheduledAt: integer('scheduled_at', { mode: 'timestamp' }),
  /** Set while the page is in the trash. Such a page is offline and has no address. Kept by lib/trash.ts */
  deletedAt: integer('deleted_at', { mode: 'timestamp' }),
  /** What the page gave up when it was trashed, to give it back on restore */
  trashed: text('trashed', { mode: 'json' }).$type<{ slug: string; published: boolean }>(),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_pages_slug').on(table.slug),
  index('idx_pages_type').on(table.type),
  index('idx_pages_published').on(table.published),
  index('idx_pages_created_at').on(table.createdAt),
  index('idx_pages_template_type').on(table.templateType),
  index('idx_pages_updated_at').on(table.updatedAt),
  index('idx_pages_is_homepage').on(table.isHomepage),
  index('idx_pages_parent_id').on(table.parentId),
  uniqueIndex('idx_pages_path').on(table.path),
  // Each language has its own addresses
  uniqueIndex('idx_pages_locale_slug').on(table.locale, table.slug),
]);

/**
 * Redirects - An old address that sends visitors to a new one. Both are paths such as `/about`
 */
export const redirects = sqliteTable('redirects', {
  id: text('id').primaryKey(),
  fromPath: text('from_path').notNull().unique(),
  toPath: text('to_path').notNull(),
  status: integer('status').$type<301 | 302>().default(301).notNull(),
  hits: integer('hits').default(0).notNull(),
  lastHitAt: integer('last_hit_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

/**
 * Addresses that were asked for and do not exist. They show which redirects are missing
 */
export const notFoundPaths = sqliteTable('not_found_paths', {
  path: text('path').primaryKey(),
  hits: integer('hits').default(0).notNull(),
  lastHitAt: integer('last_hit_at', { mode: 'timestamp' }).notNull(),
});

/**
 * Page revisions table - Older versions of a page that can be restored
 */
export const pageRevisions = sqliteTable('page_revisions', {
  id: text('id').primaryKey(),
  pageId: text('page_id').notNull().references(() => pages.id, { onDelete: 'cascade' }),
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  title: text('title').notNull(),
  kind: text('kind', { enum: REVISION_KINDS }).notNull(),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_page_revisions_page_id').on(table.pageId, table.createdAt),
]);

/**
 * Media folders - A flat grouping of the library. Deleting one puts its files back at the top level
 */
export const mediaFolders = sqliteTable('media_folders', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

/**
 * Media table - Stores uploaded file metadata. `url` is `/uploads/<filename>`, without the domain
 */
export const media = sqliteTable('media', {
  id: text('id').primaryKey(),
  /** Who can see it. NULL means everyone */
  access: text('access', { mode: 'json' }).$type<Access>(),
  filename: text('filename').notNull(),
  originalName: text('original_name').notNull(),
  title: text('title'),
  url: text('url').notNull(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  width: integer('width'),
  height: integer('height'),
  altText: text('alt_text'),
  folderId: text('folder_id').references(() => mediaFolders.id, { onDelete: 'set null' }),
  /** `{ x, y }` in percent, or null for the centre */
  focalPoint: text('focal_point', { mode: 'json' }).$type<{ x: number; y: number }>(),
  /** The WebP versions of an image: `{ width, height, filename, size }` each */
  variants: text('variants', { mode: 'json' }).$type<Array<{ width: number; height: number; filename: string; size: number }>>()
    .notNull()
    .default(sql`'[]'`),
  uploadedBy: text('uploaded_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_media_uploaded_by').on(table.uploadedBy),
  index('idx_media_created_at').on(table.createdAt),
  index('idx_media_folder_id').on(table.folderId),
  index('idx_media_mime_type').on(table.mimeType),
]);

/**
 * Site Settings table - Key-value store for global configuration
 */
export const siteSettings = sqliteTable('site_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

// Type exports
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
export type Page = typeof pages.$inferSelect;
export type Redirect = typeof redirects.$inferSelect;
export type NewRedirect = typeof redirects.$inferInsert;
export type NewPage = typeof pages.$inferInsert;
export type PageRevision = typeof pageRevisions.$inferSelect;
export type MediaFolder = typeof mediaFolders.$inferSelect;
export type Media = typeof media.$inferSelect;
export type NewMedia = typeof media.$inferInsert;
export type SiteSetting = typeof siteSettings.$inferSelect;
export type NewSiteSetting = typeof siteSettings.$inferInsert;

/**
 * Theme Settings table - Global theme configuration (colors, typography, etc.)
 */
export const themeSettings = sqliteTable('theme_settings', {
  id: text('id').primaryKey().default('default'),
  settings: text('settings', { mode: 'json' }).$type<Record<string, unknown>>(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

/**
 * Page Settings table - Per-page SEO, social, and custom code settings
 */
export const pageSettings = sqliteTable('page_settings', {
  pageId: text('page_id').primaryKey().references(() => pages.id, { onDelete: 'cascade' }),
  settings: text('settings', { mode: 'json' }).$type<Record<string, unknown>>(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

// Additional type exports
export type ThemeSetting = typeof themeSettings.$inferSelect;
export type NewThemeSetting = typeof themeSettings.$inferInsert;
export type PageSetting = typeof pageSettings.$inferSelect;
export type NewPageSetting = typeof pageSettings.$inferInsert;

/**
 * Section Templates table - Reusable saved element/group templates for the template library
 */
export const sectionTemplates = sqliteTable('section_templates', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  category: text('category', {
    enum: ['hero', 'features', 'cta', 'contact', 'testimonials', 'pricing', 'faq', 'footer', 'header', 'content', 'gallery', 'other'],
  }).default('other').notNull(),
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  thumbnail: text('thumbnail'),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  /** Set while the template is in the trash */
  deletedAt: integer('deleted_at', { mode: 'timestamp' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_section_templates_category').on(table.category),
  index('idx_section_templates_created_at').on(table.createdAt),
]);

/**
 * Global Elements table - Stored once and referenced by pages. It has the same draft and
 * publish fields as a page, and the same property names, so that both are saved by
 * lib/page-service.ts
 */
export const globalElements = sqliteTable('global_elements', {
  id: text('id').primaryKey(),
  title: text('name').notNull(),
  /** Empty for the main language */
  locale: text('locale').notNull().default(''),
  /** Shared by the translations of one thing: the ID of the first of them. NULL while there is only one */
  translationGroup: text('translation_group'),
  /** The version of the original that this translation was made from */
  sourceVersion: integer('source_version'),
  /** What pages show */
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  draftJson: text('draft_json', { mode: 'json' }).$type<Record<string, unknown>>(),
  version: integer('version').default(1).notNull(),
  draftSavedBy: text('draft_saved_by'),
  draftSavedAt: integer('draft_saved_at', { mode: 'timestamp' }),
  publishedAt: integer('published_at', { mode: 'timestamp' }),
  /** Always true: what pages show of an element is decided by publishing the page */
  published: integer('published', { mode: 'boolean' }).default(true).notNull(),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});

/**
 * Older versions of a global element. The columns match page_revisions
 */
export const globalElementRevisions = sqliteTable('global_element_revisions', {
  id: text('id').primaryKey(),
  pageId: text('element_id').notNull().references(() => globalElements.id, { onDelete: 'cascade' }),
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  title: text('title').notNull(),
  kind: text('kind', { enum: REVISION_KINDS }).notNull(),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_global_element_revisions_element_id').on(table.pageId, table.createdAt),
]);

// Template and global element type exports
export type SectionTemplate = typeof sectionTemplates.$inferSelect;
export type NewSectionTemplate = typeof sectionTemplates.$inferInsert;
export type GlobalElement = typeof globalElements.$inferSelect;
export type NewGlobalElement = typeof globalElements.$inferInsert;

/**
 * Invites table - One-time invite links for new users
 */
export const invites = sqliteTable('invites', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  email: text('email'),
  role: text('role', { enum: ['admin', 'editor', 'viewer'] }).default('editor').notNull(),
  roleId: text('role_id').references(() => roles.id, { onDelete: 'set null' }),
  usedAt: integer('used_at', { mode: 'timestamp' }),
  usedBy: text('used_by').references(() => users.id, { onDelete: 'set null' }),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_invites_token').on(table.token),
]);

/**
 * Activity Logs table - Track all user actions
 */
export const activityLogs = sqliteTable('activity_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  username: text('username').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  entityName: text('entity_name'),
  details: text('details', { mode: 'json' }).$type<Record<string, unknown>>(),
  ipAddress: text('ip_address'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [
  index('idx_activity_logs_user_id').on(table.userId),
  index('idx_activity_logs_created_at').on(table.createdAt),
  index('idx_activity_logs_action').on(table.action),
]);

// Invite and activity log type exports
export type Role = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;
export type Invite = typeof invites.$inferSelect;
export type NewInvite = typeof invites.$inferInsert;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type NewActivityLog = typeof activityLogs.$inferInsert;

/**
 * Style classes table - Reusable styling that elements apply by ID. `styling` holds the three
 * layers of a style (base, states, narrower screens), named as the props of an element
 */
export const styleClasses = sqliteTable('style_classes', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  label: text('label').notNull(),
  category: text('category', {
    enum: ['layout', 'typography', 'background', 'border', 'effects', 'custom'],
  }).default('custom').notNull(),
  styling: text('styling', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  /** Not a foreign key that blocks deletion: a class outlives the account that made it */
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});
export type StyleClassRow = typeof styleClasses.$inferSelect;

/**
 * Installed plugins. The code is in data/plugins/<id>. `pending` is work for the next start:
 * the server migrates and calls the plugin before it listens (see lib/plugins/)
 */
export const plugins = sqliteTable('plugins', {
  id: text('id').primaryKey(),
  version: text('version').notNull(),
  status: text('status', { enum: ['active', 'inactive', 'error'] }).default('inactive').notNull(),
  settings: text('settings', { mode: 'json' }).$type<Record<string, unknown>>(),
  error: text('error'),
  pending: text('pending', { mode: 'json' }).$type<{ op: 'activate'; from?: string } | { op: 'update'; from: string }>(),
  installedAt: integer('installed_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
});
export type PluginRow = typeof plugins.$inferSelect;

/** Which migration files of a plugin have run */
export const pluginMigrations = sqliteTable('plugin_migrations', {
  pluginId: text('plugin_id').notNull(),
  name: text('name').notNull(),
  appliedAt: integer('applied_at', { mode: 'timestamp' })
    .default(sql`(unixepoch())`)
    .notNull(),
}, (table) => [primaryKey({ columns: [table.pluginId, table.name] })]);

/** Managed custom code. `server` scripts run in the process, the others go into public pages */
export const scripts = sqliteTable('scripts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  type: text('type', { enum: SCRIPT_TYPES }).notNull(),
  code: text('code').notNull().default(''),
  src: text('src').notNull().default(''),
  position: text('position', { enum: SCRIPT_POSITIONS }).notNull().default('head'),
  loading: text('loading', { enum: SCRIPT_LOADING }).notNull().default('normal'),
  conditions: text('conditions', { mode: 'json' }).$type<ScriptConditions>().notNull(),
  consentCategory: text('consent_category', { enum: CONSENT_CATEGORIES }),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull(),
});
export type ScriptRow = typeof scripts.$inferSelect;

/** Every saved state of a script */
export const scriptRevisions = sqliteTable('script_revisions', {
  id: text('id').primaryKey(),
  scriptId: text('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  data: text('data', { mode: 'json' }).$type<ScriptInput>().notNull(),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull(),
}, (table) => [index('idx_script_revisions_script_id').on(table.scriptId, table.createdAt)]);

/** The last errors of a script, from browsers of logged-in users or from the server */
export const scriptErrors = sqliteTable('script_errors', {
  id: text('id').primaryKey(),
  scriptId: text('script_id').notNull().references(() => scripts.id, { onDelete: 'cascade' }),
  message: text('message').notNull(),
  line: integer('line'),
  page: text('page'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull(),
}, (table) => [index('idx_script_errors_script_id').on(table.scriptId, table.createdAt)]);

/** Work that runs later. See lib/jobs.ts */
export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  payload: text('payload', { mode: 'json' }).$type<unknown>(),
  runAt: integer('run_at', { mode: 'timestamp_ms' }).notNull(),
  status: text('status', { enum: ['pending', 'running', 'done', 'failed'] }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  lastError: text('last_error'),
  lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
  /** Only one waiting job per key. Cleared when a single job is done */
  uniqueKey: text('unique_key').unique(),
  /** Cron text of a repeating job */
  schedule: text('schedule'),
  /** Set when the job was given up, and for a repeating job until it succeeds again */
  failedAt: integer('failed_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
}, (table) => [index('idx_jobs_due').on(table.status, table.runAt)]);
export type JobRow = typeof jobs.$inferSelect;

/** What was sent, for 30 days. The text is only kept where nothing is really sent */
export const emailLog = sqliteTable('email_log', {
  id: text('id').primaryKey(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  status: text('status', { enum: ['queued', 'sent', 'captured', 'failed'] }).notNull(),
  error: text('error'),
  html: text('html'),
  text: text('text'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
}, (table) => [index('idx_email_log_created_at').on(table.createdAt)]);

/** Links that are sent by email: a new password, or a new address. `id` is the hash of the token */
export const accountTokens = sqliteTable('account_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['reset', 'email'] }).notNull(),
  /** The new address, for `email` */
  email: text('email'),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
}, (table) => [index('idx_account_tokens_user_id').on(table.userId)]);

// ─── Content types and their entries ───────────────────────────────────

const createdAt = () => integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull();
const updatedAt = () => integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).notNull();

export const contentTypes = sqliteTable('content_types', {
  id: text('id').primaryKey(),
  /** Used in permissions and in the admin. Never changes */
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('file-text'),
  fields: text('fields', { mode: 'json' }).$type<FieldDefinition[]>().notNull(),
  settings: text('settings', { mode: 'json' }).$type<ContentTypeSettings>().notNull(),
  /** `user`, `core` or the ID of the plugin that defines it */
  source: text('source').notNull().default('user'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * One entry of a content type. The columns for drafts and publishing have the names of the pages
 * table, so that lib/page-service.ts handles both
 */
export const entries = sqliteTable('entries', {
  id: text('id').primaryKey(),
  /** Who can see it. NULL means everyone */
  access: text('access', { mode: 'json' }).$type<Access>(),
  /** The member who owns the entry. Set by the server only */
  memberId: text('member_id').references((): AnySQLiteColumn => members.id, { onDelete: 'set null' }),
  typeId: text('type_id').notNull().references(() => contentTypes.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  slug: text('slug').notNull(),
  /** The public address. Kept by lib/page-paths.ts */
  path: text('path'),
  /** Empty for the main language */
  locale: text('locale').notNull().default(''),
  /** Shared by the translations of one thing: the ID of the first of them. NULL while there is only one */
  translationGroup: text('translation_group'),
  /** The version of the original that this translation was made from */
  sourceVersion: integer('source_version'),
  /** The published values of the fields */
  data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  draftData: text('draft_data', { mode: 'json' }).$type<Record<string, unknown>>(),
  /** The published body from the builder, for types that have one */
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>(),
  draftJson: text('draft_json', { mode: 'json' }).$type<Record<string, unknown>>(),
  /** SEO, custom code and the like, as in page_settings */
  settings: text('settings', { mode: 'json' }).$type<Record<string, unknown>>(),
  version: integer('version').default(1).notNull(),
  draftSavedBy: text('draft_saved_by'),
  draftSavedAt: integer('draft_saved_at', { mode: 'timestamp' }),
  publishedAt: integer('published_at', { mode: 'timestamp' }),
  published: integer('published', { mode: 'boolean' }).default(false).notNull(),
  authorId: text('author_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  scheduledAt: integer('scheduled_at', { mode: 'timestamp' }),
  deletedAt: integer('deleted_at', { mode: 'timestamp' }),
  trashed: text('trashed', { mode: 'json' }).$type<{ slug: string; published: boolean }>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('idx_entries_type_slug').on(table.typeId, table.locale, table.slug),
  uniqueIndex('idx_entries_path').on(table.path),
  index('idx_entries_type_created').on(table.typeId, table.createdAt),
  index('idx_entries_updated_at').on(table.updatedAt),
]);

export const entryRevisions = sqliteTable('entry_revisions', {
  id: text('id').primaryKey(),
  pageId: text('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  contentJson: text('content_json', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  data: text('data', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  title: text('title').notNull(),
  kind: text('kind', { enum: REVISION_KINDS }).notNull(),
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (table) => [index('idx_entry_revisions_entry_id').on(table.pageId, table.createdAt)]);

/** The values of the fields, spread out so that lists can filter and sort by them. Follows `draftData ?? data` */
export const entryIndex = sqliteTable('entry_index', {
  entryId: text('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  field: text('field').notNull(),
  textValue: text('text_value'),
  numberValue: real('number_value'),
  dateValue: text('date_value'),
}, (table) => [
  index('idx_entry_index_entry').on(table.entryId, table.field),
  index('idx_entry_index_number').on(table.field, table.numberValue, table.entryId),
  index('idx_entry_index_text').on(table.field, table.textValue, table.entryId),
  index('idx_entry_index_date').on(table.field, table.dateValue, table.entryId),
]);

export const entryRelations = sqliteTable('entry_relations', {
  fromId: text('from_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  field: text('field').notNull(),
  toId: text('to_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
}, (table) => [
  primaryKey({ columns: [table.fromId, table.field, table.toId] }),
  index('idx_entry_relations_to').on(table.toId),
]);

export const taxonomies = sqliteTable('taxonomies', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const terms = sqliteTable('terms', {
  id: text('id').primaryKey(),
  taxonomyId: text('taxonomy_id').notNull().references(() => taxonomies.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  parentId: text('parent_id'),
  /** Empty for the main language */
  locale: text('locale').notNull().default(''),
  translationGroup: text('translation_group'),
}, (table) => [uniqueIndex('idx_terms_slug').on(table.taxonomyId, table.locale, table.slug)]);

export const entryTerms = sqliteTable('entry_terms', {
  entryId: text('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
  termId: text('term_id').notNull().references(() => terms.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.entryId, table.termId] }),
  index('idx_entry_terms_term').on(table.termId),
]);

/** Navigation menus. See lib/menus.ts */
export const menus = sqliteTable('menus', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Empty for the main language */
  locale: text('locale').notNull().default(''),
  translationGroup: text('translation_group'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const menuItems = sqliteTable('menu_items', {
  id: text('id').primaryKey(),
  menuId: text('menu_id').notNull().references(() => menus.id, { onDelete: 'cascade' }),
  /** The entry above. Not a foreign key: a menu is always written as a whole */
  parentId: text('parent_id'),
  /** Among the entries with the same parent */
  position: integer('position').notNull(),
  label: text('label').notNull().default(''),
  type: text('type', { enum: MENU_ITEM_TYPES }).notNull(),
  /** A page or entry, kept by ID so that renaming it changes nothing. Not a foreign key: it stays when the page goes */
  targetId: text('target_id'),
  url: text('url').notNull().default(''),
  newTab: integer('new_tab', { mode: 'boolean' }).notNull().default(false),
  cssClass: text('css_class').notNull().default(''),
  conditions: text('conditions', { mode: 'json' }).$type<VisibilityRules>(),
}, (table) => [index('idx_menu_items_menu_id').on(table.menuId)]);
export type MenuItemRow = typeof menuItems.$inferSelect;

export type ContentTypeRow = typeof contentTypes.$inferSelect;
export type Entry = typeof entries.$inferSelect;

/** Messages sent with forms. `formId` is `<document>.<node>` of the Form block */
export const formSubmissions = sqliteTable('form_submissions', {
  id: text('id').primaryKey(),
  formId: text('form_id').notNull(),
  formName: text('form_name').notNull(),
  data: text('data', { mode: 'json' }).$type<SubmissionValue[]>().notNull(),
  status: text('status', { enum: SUBMISSION_STATUSES }).notNull().default('new'),
  /** The address path it was sent from */
  page: text('page').notNull().default(''),
  /** The IP address, hashed with the date, so that it cannot be followed over days */
  ipHash: text('ip_hash').notNull().default(''),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
}, (table) => [
  index('idx_form_submissions_form').on(table.formId, table.createdAt),
  index('idx_form_submissions_ip').on(table.ipHash, table.createdAt),
]);
export type FormSubmissionRow = typeof formSubmissions.$inferSelect;

/** Visitor accounts. They are not users of the admin and never become one */
export const members = sqliteTable('members', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  status: text('status', { enum: MEMBER_STATUSES }).notNull(),
  profile: text('profile', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp' }),
});

export const memberSessions = sqliteTable('member_sessions', {
  id: text('id').primaryKey(),
  memberId: text('member_id').notNull().references(() => members.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
}, (table) => [index('idx_member_sessions_member').on(table.memberId)]);

export const memberGroups = sqliteTable('member_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
});

export const memberGroupMembers = sqliteTable('member_group_members', {
  memberId: text('member_id').notNull().references(() => members.id, { onDelete: 'cascade' }),
  groupId: text('group_id').notNull().references(() => memberGroups.id, { onDelete: 'cascade' }),
}, (table) => [primaryKey({ columns: [table.memberId, table.groupId] })]);

/** Links sent by email: confirm, reset, new address and invitation. Only a hash of the token is stored */
export const memberTokens = sqliteTable('member_tokens', {
  id: text('id').primaryKey(),
  memberId: text('member_id').references(() => members.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['confirm', 'reset', 'email', 'invite'] }).notNull(),
  email: text('email').notNull(),
  groupIds: text('group_ids', { mode: 'json' }).$type<string[]>(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

// ─── API, webhooks and imports ─────────────────────────────────────────

/** Keys of the public API. Only a hash of a key is stored */
export const apiKeys = sqliteTable('api_keys', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** The first characters of the key, to tell keys apart */
  prefix: text('prefix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  permissions: text('permissions', { mode: 'json' }).$type<string[]>().notNull(),
  rateLimit: integer('rate_limit').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }),
  lastUsedAt: integer('last_used_at', { mode: 'timestamp' }),
  /** A key never does more than this user may do now, and ends with the account */
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
export type ApiKeyRow = typeof apiKeys.$inferSelect;

export const webhookEndpoints = sqliteTable('webhooks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  events: text('events', { mode: 'json' }).$type<WebhookEvent[]>().notNull(),
  /** Encrypted, to sign with it */
  secret: text('secret').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull(),
  /** Events are only sent while this user may read what they are about */
  createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
export type WebhookRow = typeof webhookEndpoints.$inferSelect;

export const webhookDeliveries = sqliteTable('webhook_deliveries', {
  id: text('id').primaryKey(),
  webhookId: text('webhook_id').notNull().references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  /** The exact text that is sent and signed */
  payload: text('payload').notNull(),
  status: text('status', { enum: ['pending', 'ok', 'failed'] }).notNull(),
  responseStatus: integer('response_status'),
  error: text('error'),
  attempts: integer('attempts').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => [index('idx_webhook_deliveries_webhook').on(table.webhookId, table.createdAt)]);

/** What an import made, so that running it again does not make it twice */
export const importRefs = sqliteTable('import_refs', {
  /** The site the file came from */
  source: text('source').notNull(),
  kind: text('kind').notNull(),
  externalId: text('external_id').notNull(),
  localId: text('local_id').notNull(),
}, (table) => [primaryKey({ columns: [table.source, table.kind, table.externalId] })]);

/** An uploaded WordPress file and how far its import is */
export const imports = sqliteTable('imports', {
  id: text('id').primaryKey(),
  fileName: text('file_name').notNull(),
  status: text('status', { enum: ['running', 'done', 'failed'] }).notNull(),
  done: integer('done').notNull().default(0),
  total: integer('total').notNull().default(0),
  report: text('report', { mode: 'json' }).$type<{ created: Record<string, number>; skipped: number; notes: string[] }>().notNull(),
  createdBy: text('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
export type ImportRow = typeof imports.$inferSelect;
