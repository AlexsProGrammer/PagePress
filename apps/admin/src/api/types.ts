// PagePress v0.0.43 - 2026-12-31
// The shapes that the API sends and takes

import type { Access } from '@pagepress/types';
import type { TemplateConditions } from '@pagepress/types';
import type {
  DraftConflict,
  PageRevisionSummary,
  Permission,
  RevisionKind,
  SectionTemplateCategory,
  SessionInfo,
  SiteSettings,
  SiteStart,
  TemplateType,
} from '@pagepress/types';
export type { DraftConflict, PageRevisionSummary, RevisionKind, SectionTemplateCategory, SessionInfo, TemplateType };

/**
 * User data returned from API
 */
export interface User {
  id: string;
  username: string;
  email: string;
  role: 'super_admin' | 'admin' | 'editor' | 'viewer';
  roleId?: string | null;
  /** Only sent for the logged-in user */
  roleName?: string;
  permissions?: Permission[];
  /** Only sent for the logged-in user */
  adminLanguage?: string | null;
  avatarUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
  lockedAt?: string | null;
  lastLoginAt?: string | null;
  failedLoginAttempts?: number;
}

/**
 * Auth response types
 */
export interface AuthResponse {
  message: string;
  user: User;
}

export interface MeResponse {
  user: User;
}

/**
 * Health check response
 */
export interface HealthResponse {
  /** Only for logged-in users, and only while it is on */
  safeMode?: boolean;
  status: string;
  timestamp: string;
  version: string;
  uptime: number;
  responseTimeMs: number;
  database: {
    connected: boolean;
    type: string;
  };
  memory: {
    heapUsed: number;
    heapTotal: number;
    rss: number;
  };
}

/** The invite, or for the first account the setup token and the website */
export interface RegisterOptions {
  inviteToken?: string;
  setupToken?: string;
  siteName?: string;
  language?: string;
  siteUrl?: string;
  startWith?: SiteStart;
  startValues?: { phone?: string; address?: string };
}

/**
 * Page types
 */
export interface Page {
  id: string;
  /** Who can see this; no value means everyone */
  access?: Access | null;
  title: string;
  slug: string;
  /** The published content. Lists do not send it */
  contentJson?: Record<string, unknown> | null;
  /** The public address, such as /services/web-design. Not set for templates */
  path?: string | null;
  /** The page above this one, if it has one */
  parentId?: string | null;
  /** Unpublished changes, only sent for a single page */
  draftJson?: Record<string, unknown> | null;
  /** Whether there are unpublished changes, only sent in lists */
  hasDraft?: boolean;
  version?: number;
  /** When the page goes live by itself */
  scheduledAt?: string | null;
  publishedAt?: string | null;
  published: boolean;
  /** Empty for the main language of the site */
  locale?: string;
  isHomepage: boolean;
  /** 'global' is a global element opened in the builder */
  /** `page`, `template`, `global`, or the slug of the content type of an entry */
  type: string;
  /** An entry of a content type, edited through /entries */
  entry?: boolean;
  templateType?: TemplateType | null;
  /** Where a header, footer or entry template is used. Null means the whole site */
  conditions?: TemplateConditions | null;
  authorId: string;
  /** Sent in lists and for a single page */
  authorUsername?: string | null;
  createdAt: string;
  updatedAt: string;
  author?: {
    id: string;
    username: string;
  };
}

export interface PageListResponse {
  pages: Page[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CreatePageData {
  title: string;
  slug?: string;
  contentJson?: Record<string, unknown>;
  published?: boolean;
  type?: 'page' | 'post' | 'template';
  isHomepage?: boolean;
  parentId?: string | null;
}

export interface UpdatePageData {
  title?: string;
  slug?: string;
  published?: boolean;
  type?: 'page' | 'post' | 'template';
  isHomepage?: boolean;
  parentId?: string | null;
}

/**
 * Redirects: an old address that sends visitors to a new one
 */
export interface Redirect {
  id: string;
  fromPath: string;
  toPath: string;
  status: 301 | 302;
  hits: number;
  lastHitAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RedirectInput {
  fromPath: string;
  toPath: string;
  status?: 301 | 302;
}

/** An address that visitors asked for and that does not exist */
export interface MissingAddress {
  path: string;
  hits: number;
  lastHitAt: string;
}

/**
 * Template types
 */

export interface TemplateListResponse {
  templates: Page[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CreateTemplateData {
  title: string;
  slug?: string;
  contentJson?: Record<string, unknown>;
  published?: boolean;
  templateType?: TemplateType;
  conditions?: TemplateConditions | null;
}

export interface UpdateTemplateData {
  title?: string;
  slug?: string;
  published?: boolean;
  templateType?: TemplateType;
  conditions?: TemplateConditions | null;
}

/**
 * Section template types
 */

export interface SectionTemplate {
  id: string;
  name: string;
  description: string | null;
  category: SectionTemplateCategory;
  /** `{ rootId, nodes }`. Entries of earlier versions are a single element */
  contentJson: Record<string, unknown>;
  /** Saved by an earlier version without the elements inside it */
  incomplete: boolean;
  thumbnail: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SectionTemplateListResponse {
  sectionTemplates: SectionTemplate[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CreateSectionTemplateData {
  name: string;
  description?: string | null;
  category?: SectionTemplateCategory;
  contentJson: Record<string, unknown>;
  thumbnail?: string;
}

export interface UpdateSectionTemplateData {
  name?: string;
  description?: string | null;
  category?: SectionTemplateCategory;
  contentJson?: Record<string, unknown>;
  thumbnail?: string | null;
}

/**
 * Global element types
 */
export interface GlobalElement {
  id: string;
  title: string;
  contentJson: Record<string, unknown>;
  draftJson: Record<string, unknown> | null;
  version: number;
  publishedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalElementSummary {
  id: string;
  name: string;
  /** Empty for the main language of the site */
  locale?: string;
  /** Pages and other global elements that use it */
  uses: number;
  hasDraft: boolean;
  /** Saved by an earlier version without its content */
  leftover: boolean;
  updatedAt: string;
}

export interface GlobalElementUses {
  pages: Array<{ id: string; title: string; type: string; entry?: boolean }>;
  globalElements: Array<{ id: string; name: string }>;
}

/** What the builder can open */
export type DocumentKind = 'page' | 'global' | 'entry';

/**
 * Media types
 */
export type {
  FocalPoint, MediaFolder, MediaItem, MediaKind, MediaUsage, MediaVariant,
} from '@pagepress/types';
import type { FocalPoint, MediaItem, MediaKind } from '@pagepress/types';

/** The name the library used before its file shape moved to the shared package */
export type Media = MediaItem;

export interface MediaListResponse {
  media: MediaItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface MediaListParams {
  page?: number;
  limit?: number;
  kind?: MediaKind;
  /** A folder ID, or `none` for files outside every folder */
  folder?: string;
  search?: string;
  sort?: 'newest' | 'oldest' | 'name' | 'size';
  altMissing?: boolean;
}

/** What the library changes on a file. Only the fields that are sent change */
export interface MediaUpdate {
  title?: string | null;
  altText?: string | null;
  folderId?: string | null;
  focalPoint?: FocalPoint | null;
}


/**
 * Settings endpoints. The fields are defined in the shared package
 */
export type { SiteSettings } from '@pagepress/types';
import type { DynamicDataField } from '@pagepress/types';

export interface SettingsResponse {
  settings: SiteSettings;
}

/**
 * Theme settings types
 * Re-export from global types for API usage
 */
export type { GlobalColor, GlobalTypography, GlobalThemeSettings, PageSettings, ThemeBreakpoint, SpacingConfig } from '@/components/builder/global/types';

import type { GlobalThemeSettings, PageSettings } from '@/components/builder/global/types';

export interface ThemeSettingsResponse {
  settings: GlobalThemeSettings;
}

export interface PageSettingsResponse {
  settings: PageSettings;
}

/**
 * Dynamic data source item (from API)
 */
export interface DynamicDataSourceItem {
  field: DynamicDataField;
  label: string;
  category: 'site' | 'page' | 'user' | 'custom' | 'item' | 'archive' | 'member';
  description: string;
  valueType: 'text' | 'url' | 'date' | 'image';
}

/**
 * How much content a user owns
 */
export interface UserContent {
  pages: number;
  media: number;
  sectionTemplates: number;
  globalElements: number;
  invites: number;
}

/**
 * User list response
 */
export interface UserListResponse {
  users: User[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/**
 * Role types
 */
export interface Role {
  id: string;
  name: string;
  description: string | null;
  permissions: Record<string, boolean>;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Invite types
 */
export interface Invite {
  id: string;
  /** Only sent when the invite is created, the server does not keep it */
  token?: string;
  /** Whether the link was emailed, when it was just created */
  sent?: boolean;
  email: string | null;
  roleId?: string | null;
  role: 'super_admin' | 'admin' | 'editor' | 'viewer';
  usedAt: string | null;
  usedBy: string | null;
  createdBy: string;
  createdByUsername?: string;
  expiresAt: string;
  createdAt: string;
}

/**
 * Activity log entry
 */
export interface ActivityLogEntry {
  id: string;
  userId: string | null;
  username: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityName: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export type ResetScope = 'pages' | 'media' | 'content' | 'factory';

export interface ResetItem {
  label: string;
  count: number;
}

export interface ResetPreview {
  scope: ResetScope;
  title: string;
  description: string;
  keeps: string[];
  items: ResetItem[];
  /** The name that must be typed to confirm */
  siteTitle: string;
  backupFolder: string;
}

export interface ResetResult {
  scope: ResetScope;
  message: string;
  items: ResetItem[];
  files: number;
  backup: { name: string; path: string };
}

export interface BackupFile {
  name: string;
  size: number;
  createdAt: string;
}

export interface BackupListResponse {
  backups: BackupFile[];
  folder: string;
}

export interface ActivityLogListResponse {
  logs: ActivityLogEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
