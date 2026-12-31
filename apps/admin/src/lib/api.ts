// PagePress v0.0.37 - 2026-12-30
// API client for communicating with the backend — retries after a new login, timeout, abort

import type { AttentionItem, ChecklistItem, DashboardPage, SiteStart, SearchResult, SettingsUpdate, SiteSettings, StyleBag, StyleClass, StyleClassCategory, StyleClassUsage } from '@pagepress/types';
import type {
  DraftConflict, PageRevisionSummary, Permission, RevisionKind, SectionTemplateCategory, SessionInfo, TemplateType,
} from '@pagepress/types';

export type { DraftConflict, PageRevisionSummary, RevisionKind, SectionTemplateCategory, SessionInfo, TemplateType };

/**
 * Base API URL - In development, use the Vite proxy to avoid CORS/cookie issues
 * The proxy is configured in vite.config.ts to forward /api/* to localhost:3000
 */
const API_BASE_URL = import.meta.env.VITE_API_URL || '/pp-admin/api';

/**
 * Default request timeout in milliseconds
 */
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * API Error class for handling API errors
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public statusText: string,
    public data?: Record<string, unknown>
  ) {
    super((data?.error as string) || (data?.message as string) || statusText);
    this.name = 'ApiError';
  }
}

/**
 * Called when a request finds the session ended. Resolves with true once the user has
 * logged in again, so that the request can be repeated. Set by the auth store.
 */
let onUnauthorized: (() => Promise<boolean>) | null = null;

export function setOnUnauthorized(cb: (() => Promise<boolean>) | null): void {
  onUnauthorized = cb;
}

/** For these a 401 is the answer, not the end of a session */
const NO_LOGIN_PROMPT = ['/auth/login', '/auth/register', '/auth/logout', '/auth/me'];

/**
 * One request with its own timeout. After a 401 it waits for a new login and is sent once more
 */
async function send(endpoint: string, options: RequestInit, timeoutMs: number): Promise<Response> {
  const attempt = async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        credentials: 'include',
        signal: options.signal ?? controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const response = await attempt();
  if (response.status !== 401 || NO_LOGIN_PROMPT.includes(endpoint)) return response;
  return (await onUnauthorized?.()) ? attempt() : response;
}

/**
 * Unwrap the `{ success, data }` envelope. If the response contains a
 * `success: true` wrapper, return `data`; otherwise return the raw body.
 * This provides backward compatibility during the migration.
 */
function unwrapResponse<T>(body: Record<string, unknown>): T {
  if (body.success === true && 'data' in body) {
    return body.data as T;
  }
  return body as T;
}

async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;

  if (!response.ok) {
    throw new ApiError(response.status, response.statusText, data);
  }

  return unwrapResponse<T>(data);
}

/**
 * Fetch wrapper with default options for API calls
 */
async function fetchApi<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  // Only set Content-Type for requests with a body
  const headers: HeadersInit = options.body
    ? { 'Content-Type': 'application/json', ...options.headers }
    : { ...options.headers };

  return readResponse<T>(await send(endpoint, { ...options, headers }, DEFAULT_TIMEOUT_MS));
}

/**
 * Fetch wrapper for multipart form data (file uploads)
 */
async function fetchApiFormData<T>(
  endpoint: string,
  formData: FormData
): Promise<T> {
  // Double for uploads
  return readResponse<T>(await send(endpoint, { method: 'POST', body: formData }, DEFAULT_TIMEOUT_MS * 2));
}

/**
 * A form sent with progress reports, for uploads. A 401 waits for a new login and is sent once more
 */
function sendForm<T>(
  method: 'POST' | 'PUT',
  endpoint: string,
  formData: FormData,
  onProgress?: (fraction: number) => void,
  retried = false,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_BASE_URL}${endpoint}`);
    xhr.withCredentials = true;
    xhr.timeout = DEFAULT_TIMEOUT_MS * 2;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      const data = (() => {
        try {
          return JSON.parse(xhr.responseText) as Record<string, unknown>;
        } catch {
          return {};
        }
      })();
      if (xhr.status === 401 && !retried && !NO_LOGIN_PROMPT.includes(endpoint) && onUnauthorized) {
        // Wait for a new login, then send the same form once more
        onUnauthorized().then((again) => {
          if (!again) return reject(new ApiError(401, xhr.statusText, data));
          return sendForm<T>(method, endpoint, formData, onProgress, true).then(resolve, reject);
        }, reject);
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(unwrapResponse<T>(data));
      else reject(new ApiError(xhr.status, xhr.statusText, data));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Network error', { error: 'The upload failed. Check the connection and try again' }));
    xhr.ontimeout = () => reject(new ApiError(0, 'Timeout', { error: 'The upload took too long. Try a smaller file' }));
    xhr.send(formData);
  });
}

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
  avatarUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
  lockedAt?: string | null;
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
}

/**
 * Page types
 */
export interface Page {
  id: string;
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
  publishedAt?: string | null;
  published: boolean;
  isHomepage: boolean;
  /** 'global' is a global element opened in the builder */
  type: 'page' | 'post' | 'template' | 'global';
  templateType?: 'header' | 'footer' | 'notfound' | 'custom' | null;
  headerTemplateId?: string | null;
  footerTemplateId?: string | null;
  authorId: string;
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
}

export interface UpdateTemplateData {
  title?: string;
  slug?: string;
  published?: boolean;
  templateType?: TemplateType;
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
  /** Pages and other global elements that use it */
  uses: number;
  hasDraft: boolean;
  /** Saved by an earlier version without its content */
  leftover: boolean;
  updatedAt: string;
}

export interface GlobalElementUses {
  pages: Array<{ id: string; title: string; type: 'page' | 'post' | 'template' }>;
  globalElements: Array<{ id: string; name: string }>;
}

/** What the builder can open */
export type DocumentKind = 'page' | 'global';

/**
 * Media types
 */
export type {
  FocalPoint, MediaFolder, MediaItem, MediaKind, MediaUsage, MediaVariant,
} from '@pagepress/types';
import type { FocalPoint, MediaFolder, MediaItem, MediaKind, MediaUsage } from '@pagepress/types';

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

/** Sent with 409 when a file is still used: the places are listed in `details.usage` */
export function usageFromError(error: unknown): MediaUsage[] {
  if (!(error instanceof ApiError)) return [];
  const details = error.data?.details as { usage?: MediaUsage[] } | undefined;
  return details?.usage ?? [];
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
  category: 'site' | 'page' | 'user' | 'custom';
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

/** Drafts, publishing and revisions, the same for pages and global elements */
function documentEndpoints(base: '/pages' | '/global-elements') {
  return {
    /**
     * Save work in progress. Fails with 409 if `baseVersion` is no longer the latest
     */
    saveDraft: (id: string, data: { contentJson: Record<string, unknown>; baseVersion: number; keepReplaced?: boolean }) =>
      fetchApi<{ version: number; hasDraft: boolean }>(`${base}/${id}/draft`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    publish: (id: string, baseVersion?: number) =>
      fetchApi<{ page: Page }>(`${base}/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({ baseVersion }),
      }),

    discardDraft: (id: string, baseVersion?: number) =>
      fetchApi<{ version: number }>(`${base}/${id}/discard-draft`, {
        method: 'POST',
        body: JSON.stringify({ baseVersion }),
      }),

    revisions: (id: string) =>
      fetchApi<{ revisions: PageRevisionSummary[] }>(`${base}/${id}/revisions`),

    storeRevision: (id: string, contentJson: Record<string, unknown>) =>
      fetchApi<{ message: string }>(`${base}/${id}/revisions`, {
        method: 'POST',
        body: JSON.stringify({ contentJson }),
      }),

    restoreRevision: (id: string, revisionId: string, baseVersion?: number) =>
      fetchApi<{ version: number; replacedRevisionId: string | null }>(`${base}/${id}/revisions/${revisionId}/restore`, {
        method: 'POST',
        body: JSON.stringify({ baseVersion }),
      }),

    /** The draft, or a revision, rendered like the public page */
    previewUrl: (id: string, revisionId?: string) =>
      `${API_BASE_URL}${base}/${id}/preview${revisionId ? `?revision=${encodeURIComponent(revisionId)}` : ''}`,
  };
}

/**
 * API client object with all endpoints
 */
export const api = {
  /**
   * Health check endpoints
   */
  health: {
    check: () => fetchApi<HealthResponse>('/health'),
  },
  
  /**
   * What the dashboard widgets show
   */
  dashboard: {
    recent: () => fetchApi<{ pages: DashboardPage[] }>('/dashboard/recent'),
    drafts: () => fetchApi<{ pages: DashboardPage[] }>('/dashboard/drafts'),
    checklist: () => fetchApi<{ items: ChecklistItem[] }>('/dashboard/checklist'),
    attention: () => fetchApi<{ items: AttentionItem[] }>('/dashboard/attention'),
  },

  /**
   * Authentication endpoints
   */
  auth: {
    /**
     * Register a new user
     */
    register: (data: { username: string; email: string; password: string } & RegisterOptions) =>
      fetchApi<AuthResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    
    /**
     * Login with email/username and password
     */
    login: (data: { identifier: string; password: string }) =>
      fetchApi<AuthResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    
    /**
     * Logout current session
     */
    logout: () =>
      fetchApi<{ message: string }>('/auth/logout', {
        method: 'POST',
      }),
    
    /**
     * Get current authenticated user
     */
    me: () => fetchApi<MeResponse>('/auth/me'),
    
    /**
     * Refresh session token
     */
    refresh: () =>
      fetchApi<{ message: string; expiresAt: string }>('/auth/refresh', {
        method: 'POST',
      }),

    /**
     * Check setup status (public)
     */
    setupStatus: () =>
      /** `setupToken` is only sent by a development server without any account */
      fetchApi<{ setupComplete: boolean; setupToken?: string }>('/auth/setup-status'),

    /**
     * Where the current user is logged in
     */
    sessions: () => fetchApi<{ sessions: SessionInfo[] }>('/auth/sessions'),

    endSession: (id: string) =>
      fetchApi<{ message: string }>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    endOtherSessions: () => fetchApi<{ ended: number }>('/auth/sessions', { method: 'DELETE' }),

    /**
     * Update current user profile
     */
    updateProfile: (data: { username?: string; email?: string; currentPassword?: string; newPassword?: string }) =>
      fetchApi<{ user: User }>('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
  },

  /**
   * Pages endpoints
   */
  pages: {
    /**
     * List all pages with pagination
     */
    list: (params?: { page?: number; limit?: number; type?: string; published?: boolean; changed?: boolean; search?: string }) => {
      const searchParams = new URLSearchParams();
      if (params?.page) searchParams.set('page', params.page.toString());
      if (params?.limit) searchParams.set('limit', params.limit.toString());
      if (params?.type) searchParams.set('type', params.type);
      if (params?.published !== undefined) searchParams.set('published', params.published.toString());
      if (params?.changed !== undefined) searchParams.set('changed', params.changed.toString());
      if (params?.search) searchParams.set('search', params.search);
      const query = searchParams.toString();
      return fetchApi<PageListResponse>(`/pages${query ? `?${query}` : ''}`);
    },

    /**
     * Get a single page by ID
     */
    get: (id: string) => fetchApi<{ page: Page }>(`/pages/${id}`),

    /**
     * Create a new page
     */
    create: (data: CreatePageData) =>
      fetchApi<{ page: Page }>('/pages', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    /**
     * Update a page
     */
    update: (id: string, data: UpdatePageData) =>
      fetchApi<{ page: Page }>(`/pages/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    ...documentEndpoints('/pages'),

    unpublish: (id: string) =>
      fetchApi<{ page: Page }>(`/pages/${id}/unpublish`, { method: 'POST' }),

    /**
     * Delete a page
     */
    delete: (id: string) =>
      fetchApi<{ message: string }>(`/pages/${id}`, {
        method: 'DELETE',
      }),

    /**
     * Duplicate a page
     */
    duplicate: (id: string) =>
      fetchApi<{ page: Page }>(`/pages/${id}/duplicate`, {
        method: 'POST',
      }),
  },

  /**
   * Media endpoints
   */
  media: {
    /** A page of files, with the total of all files that match */
    list: (params: MediaListParams = {}) => {
      const searchParams = new URLSearchParams();
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === '' || value === false) continue;
        searchParams.set(key, value === true ? 'true' : String(value));
      }
      const query = searchParams.toString();
      return fetchApi<MediaListResponse>(`/media${query ? `?${query}` : ''}`);
    },

    get: (id: string) => fetchApi<{ media: MediaItem }>(`/media/${id}`),

    /** Upload one file. The title, alternative text and folder are sent before the file */
    upload: (
      file: File,
      fields: { title?: string; altText?: string; folderId?: string } = {},
      onProgress?: (fraction: number) => void,
    ) => {
      const formData = new FormData();
      for (const [name, value] of Object.entries(fields)) {
        if (value) formData.append(name, value);
      }
      formData.append('file', file);
      return sendForm<{ media: MediaItem }>('POST', '/media', formData, onProgress);
    },

    /** A new file under the address of this one. It must be of the same type */
    replace: (id: string, file: File, onProgress?: (fraction: number) => void) => {
      const formData = new FormData();
      formData.append('file', file);
      return sendForm<{ media: MediaItem }>('POST', `/media/${id}/replace`, formData, onProgress);
    },

    update: (id: string, changes: MediaUpdate) =>
      fetchApi<{ media: MediaItem }>(`/media/${id}`, {
        method: 'PUT',
        body: JSON.stringify(changes),
      }),

    /** Where the file is used. Empty for a file nothing links to */
    usage: (id: string) => fetchApi<{ usage: MediaUsage[] }>(`/media/${id}/usage`),

    /** Deletes a file. Used files are refused unless `force` is set */
    delete: (id: string, force = false) =>
      fetchApi<{ message: string }>(`/media/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      }),

    folders: () => fetchApi<{ folders: MediaFolder[] }>('/media/folders'),

    createFolder: (name: string) =>
      fetchApi<{ folder: { id: string; name: string } }>('/media/folders', {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),

    renameFolder: (id: string, name: string) =>
      fetchApi<{ folder: { id: string; name: string } }>(`/media/folders/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name }),
      }),

    deleteFolder: (id: string) =>
      fetchApi<{ message: string }>(`/media/folders/${id}`, { method: 'DELETE' }),
  },

  /**
   * Settings endpoints
   */
  settings: {
    /**
     * Get current settings (admin)
     */
    get: () => fetchApi<SettingsResponse>('/settings'),

    /**
     * Get public settings (no auth required)
     */
    getPublic: () => fetchApi<SettingsResponse>('/settings/public'),

    /**
     * Update settings
     */
    update: (data: SettingsUpdate) =>
      fetchApi<SettingsResponse>('/settings', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    /**
     * Resets (super admin only). Each one makes a backup first, and the name of the site is needed to confirm
     */
    reset: {
      /** What the reset would delete, with the numbers. Changes nothing */
      preview: (scope: ResetScope) => fetchApi<ResetPreview>(`/settings/reset/${scope}`),

      /** Make the backup, then reset. The name must be the site name exactly */
      run: (scope: ResetScope, confirm: string) =>
        fetchApi<ResetResult>(`/settings/reset/${scope}`, {
          method: 'POST',
          body: JSON.stringify({ confirm }),
        }),
    },
  },

  /**
   * Theme endpoints - global styling and page settings
   */
  theme: {
    /**
     * Get global theme settings
     */
    get: () => fetchApi<ThemeSettingsResponse>('/theme'),

    /**
     * Update global theme settings
     */
    update: (data: Partial<GlobalThemeSettings>) =>
      fetchApi<ThemeSettingsResponse>('/theme', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    /** Have the server fetch a Google font and keep it */
    installFont: (family: string, weights: number[]) =>
      fetchApi<ThemeSettingsResponse>('/theme/fonts/google', {
        method: 'POST',
        body: JSON.stringify({ family, weights }),
      }),

    /** Upload a WOFF2 file */
    uploadFont: (file: File, family: string, weight: string, style: string) => {
      const formData = new FormData();
      // Fields before the file: the server reads them in this order
      formData.append('family', family);
      formData.append('weight', weight);
      formData.append('style', style);
      formData.append('file', file);
      return fetchApiFormData<ThemeSettingsResponse>('/theme/fonts/upload', formData);
    },

    removeFont: (id: string) =>
      fetchApi<ThemeSettingsResponse>(`/theme/fonts/${id}`, { method: 'DELETE' }),

    /**
     * Get page-specific settings
     */
    getPageSettings: (pageId: string) =>
      fetchApi<PageSettingsResponse>(`/theme/page/${pageId}`),

    /**
     * Update page-specific settings
     */
    updatePageSettings: (pageId: string, data: Partial<PageSettings>) =>
      fetchApi<PageSettingsResponse>(`/theme/page/${pageId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
  },

  /**
   * Template endpoints — page-level templates (header, footer, 404, custom)
   */
  templates: {
    list: (params?: { page?: number; limit?: number; templateType?: string; search?: string }) => {
      const searchParams = new URLSearchParams();
      if (params?.page) searchParams.set('page', params.page.toString());
      if (params?.limit) searchParams.set('limit', params.limit.toString());
      if (params?.templateType) searchParams.set('templateType', params.templateType);
      if (params?.search) searchParams.set('search', params.search);
      const query = searchParams.toString();
      return fetchApi<TemplateListResponse>(`/templates${query ? `?${query}` : ''}`);
    },

    get: (id: string) => fetchApi<{ template: Page }>(`/templates/${id}`),

    create: (data: CreateTemplateData) =>
      fetchApi<{ template: Page }>('/templates', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: UpdateTemplateData) =>
      fetchApi<{ template: Page }>(`/templates/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      fetchApi<{ message: string }>(`/templates/${id}`, {
        method: 'DELETE',
      }),

    duplicate: (id: string) =>
      fetchApi<{ template: Page }>(`/templates/${id}/duplicate`, {
        method: 'POST',
      }),

    assign: (pageId: string, data: { headerTemplateId?: string | null; footerTemplateId?: string | null }) =>
      fetchApi<{ message: string }>(`/templates/assign/${pageId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    getSystem: () =>
      fetchApi<{ systemTemplates: Record<string, Page | null> }>('/templates/system'),
  },

  /**
   * Style class endpoints: reusable styling that elements apply by ID
   */
  styleClasses: {
    list: () => fetchApi<{ styleClasses: StyleClass[] }>('/style-classes'),

    /** Where the class is applied, before it is changed or deleted */
    usage: (id: string) => fetchApi<{ usage: StyleClassUsage }>(`/style-classes/${id}/usage`),

    create: (data: { name: string; label?: string; category?: StyleClassCategory; styling?: StyleBag }) =>
      fetchApi<{ styleClass: StyleClass }>('/style-classes', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: { name?: string; label?: string; category?: StyleClassCategory; styling?: StyleBag }) =>
      fetchApi<{ styleClass: StyleClass }>(`/style-classes/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      fetchApi<{ message: string }>(`/style-classes/${id}`, { method: 'DELETE' }),

    /** Classes kept in a browser by an earlier version. Names that exist are skipped */
    import: (classes: Array<{ name: string; label?: string; category?: StyleClassCategory; styling?: StyleBag }>) =>
      fetchApi<{ imported: Array<{ id: string; name: string }>; skipped: string[]; count: number }>('/style-classes/import', {
        method: 'POST',
        body: JSON.stringify({ classes }),
      }),
  },

  /**
   * Section template endpoints — reusable saved blocks/sections
   */
  sectionTemplates: {
    list: (params?: { page?: number; limit?: number; category?: string; search?: string }) => {
      const searchParams = new URLSearchParams();
      if (params?.page) searchParams.set('page', params.page.toString());
      if (params?.limit) searchParams.set('limit', params.limit.toString());
      if (params?.category) searchParams.set('category', params.category);
      if (params?.search) searchParams.set('search', params.search);
      const query = searchParams.toString();
      return fetchApi<SectionTemplateListResponse>(`/section-templates${query ? `?${query}` : ''}`);
    },

    getCategories: () =>
      fetchApi<{ categories: Record<string, number> }>('/section-templates/categories'),

    get: (id: string) => fetchApi<{ sectionTemplate: SectionTemplate }>(`/section-templates/${id}`),

    create: (data: CreateSectionTemplateData) =>
      fetchApi<{ sectionTemplate: SectionTemplate }>('/section-templates', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: UpdateSectionTemplateData) =>
      fetchApi<{ sectionTemplate: SectionTemplate }>(`/section-templates/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    /** The template rendered like a page */
    previewUrl: (id: string) => `${API_BASE_URL}/section-templates/${id}/preview`,

    delete: (id: string) =>
      fetchApi<{ message: string }>(`/section-templates/${id}`, {
        method: 'DELETE',
      }),

    import: (templates: Array<{ name: string; description?: string; category?: string; contentJson: Record<string, unknown> }>) =>
      fetchApi<{ imported: Array<{ id: string; name: string }>; count: number }>('/section-templates/import', {
        method: 'POST',
        body: JSON.stringify({ templates }),
      }),

    export: (params?: { ids?: string[]; category?: string }) =>
      fetchApi<{ templates: Array<{ name: string; description: string | null; category: string; contentJson: Record<string, unknown> }>; count: number }>('/section-templates/export', {
        method: 'POST',
        body: JSON.stringify(params ?? {}),
      }),
  },

  /**
   * Global element endpoints — elements synced across all page instances
   */
  /** Only finds what the permissions of the user allow */
  search: (q: string) => fetchApi<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}`),

  globalElements: {
    ...documentEndpoints('/global-elements'),

    list: () => fetchApi<{ globalElements: GlobalElementSummary[] }>('/global-elements'),

    get: (id: string) => fetchApi<{ globalElement: GlobalElement }>(`/global-elements/${id}`),

    create: (data: { name: string; tree: object; sourcePageId?: string }) =>
      fetchApi<{ globalElement: GlobalElement }>('/global-elements', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    rename: (id: string, name: string) =>
      fetchApi<{ globalElement: GlobalElement }>(`/global-elements/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name }),
      }),

    uses: (id: string) => fetchApi<GlobalElementUses>(`/global-elements/${id}/uses`),

    /** The published element as HTML and CSS, for the canvas */
    render: (id: string, prefix: string) =>
      fetchApi<{ name: string; hasDraft: boolean; html: string; css: string }>(
        `/global-elements/${id}/render?prefix=${encodeURIComponent(prefix)}`,
      ),

    /** `detach` first turns every use into ordinary elements */
    delete: (id: string, detach = false) =>
      fetchApi<{ message: string; detachedFrom: number }>(`/global-elements/${id}${detach ? '?detach=true' : ''}`, {
        method: 'DELETE',
      }),
  },

  /**
   * Dynamic data endpoints — resolve dynamic tags and list available sources
   */
  dynamicData: {
    /**
     * Resolve dynamic data fields to their current values
     */
    resolve: (fields: string[], context?: { pageId?: string; userId?: string }) =>
      fetchApi<{ resolved: Record<string, string> }>('/dynamic-data/resolve', {
        method: 'POST',
        body: JSON.stringify({ fields, context }),
      }),

    /**
     * Get available dynamic data sources for the picker UI
     */
    sources: () =>
      fetchApi<{ sources: DynamicDataSourceItem[] }>('/dynamic-data/sources'),
  },

  /**
   * Users management endpoints (admin only)
   */
  users: {
    list: (params?: { page?: number; limit?: number; search?: string }) => {
      const searchParams = new URLSearchParams();
      if (params?.page) searchParams.set('page', params.page.toString());
      if (params?.limit) searchParams.set('limit', params.limit.toString());
      if (params?.search) searchParams.set('search', params.search);
      const query = searchParams.toString();
      return fetchApi<UserListResponse>(`/users${query ? `?${query}` : ''}`);
    },

    get: (id: string) => fetchApi<{ user: User; content: UserContent }>(`/users/${id}`),

    create: (data: { username: string; email: string; password: string; role?: string; roleId?: string | null }) =>
      fetchApi<{ user: User }>('/users', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: { username?: string; email?: string; role?: string; roleId?: string | null; password?: string }) =>
      fetchApi<{ user: User }>(`/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    delete: (id: string, reassignTo?: string) =>
      fetchApi<{ message: string }>(`/users/${id}`, {
        method: 'DELETE',
        ...(reassignTo ? { body: JSON.stringify({ reassignTo }) } : {}),
      }),

    unlock: (id: string) =>
      fetchApi<{ message: string }>(`/users/${id}/unlock`, {
        method: 'POST',
      }),
  },

  /**
   * Roles management endpoints
   */
  roles: {
    list: () => fetchApi<{ roles: Role[] }>('/roles'),

    get: (id: string) => fetchApi<{ role: Role }>(`/roles/${id}`),

    create: (data: { name: string; description?: string; permissions: Record<string, boolean> }) =>
      fetchApi<{ role: Role }>('/roles', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    update: (id: string, data: { name?: string; description?: string | null; permissions?: Record<string, boolean> }) =>
      fetchApi<{ role: Role }>(`/roles/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      fetchApi<{ message: string }>(`/roles/${id}`, {
        method: 'DELETE',
      }),
  },

  /**
   * Invite management endpoints
   */
  invites: {
    list: () => fetchApi<{ invites: Invite[] }>('/invites'),

    create: (data: { email?: string; role?: string; roleId?: string | null; expiresInHours?: number }) =>
      fetchApi<{ invite: Invite }>('/invites', {
        method: 'POST',
        body: JSON.stringify(data),
      }),

    validate: (token: string) =>
      fetchApi<{ invite: { email: string | null; role: string; expiresAt: string } }>(`/invites/validate/${token}`),

    delete: (id: string) =>
      fetchApi<{ message: string }>(`/invites/${id}`, {
        method: 'DELETE',
      }),
  },

  /**
   * Activity logs endpoints. `from` and `to` are days (YYYY-MM-DD), both included
   */
  activityLogs: {
    list: (params?: { page?: number; limit?: number; action?: string; userId?: string; entityType?: string; from?: string; to?: string }) => {
      const searchParams = new URLSearchParams();
      if (params?.page) searchParams.set('page', params.page.toString());
      if (params?.limit) searchParams.set('limit', params.limit.toString());
      if (params?.action) searchParams.set('action', params.action);
      if (params?.userId) searchParams.set('userId', params.userId);
      if (params?.entityType) searchParams.set('entityType', params.entityType);
      if (params?.from) searchParams.set('from', params.from);
      if (params?.to) searchParams.set('to', params.to);
      const query = searchParams.toString();
      return fetchApi<ActivityLogListResponse>(`/activity-logs${query ? `?${query}` : ''}`);
    },
  },

  /**
   * Backups (super admin only). A backup holds password hashes and personal data
   */
  backups: {
    list: () => fetchApi<BackupListResponse>('/backups'),

    create: () => fetchApi<{ backup: BackupFile }>('/backups', { method: 'POST' }),

    remove: (name: string) =>
      fetchApi<{ message: string }>(`/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),

    /** A link that downloads the file. The session cookie is sent with it, as the page is on the same site */
    downloadUrl: (name: string) => `${API_BASE_URL}/backups/${encodeURIComponent(name)}`,
  },

  redirects: {
    /**
     * List the redirects, a page at a time
     */
    list: (params: { page?: number; limit?: number } = {}) => {
      const searchParams = new URLSearchParams();
      if (params.page) searchParams.set('page', params.page.toString());
      if (params.limit) searchParams.set('limit', params.limit.toString());
      const query = searchParams.toString();
      return fetchApi<{
        redirects: Redirect[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/redirects${query ? `?${query}` : ''}`);
    },

    /**
     * The addresses that visitors asked for most, which do not exist
     */
    missing: (limit = 50) => fetchApi<{ paths: MissingAddress[] }>(`/redirects/not-found?limit=${limit}`),

    create: (data: RedirectInput) =>
      fetchApi<{ redirect: Redirect }>('/redirects', { method: 'POST', body: JSON.stringify(data) }),

    update: (id: string, data: Partial<RedirectInput>) =>
      fetchApi<{ redirect: Redirect }>(`/redirects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

    delete: (id: string) => fetchApi<{ message: string }>(`/redirects/${id}`, { method: 'DELETE' }),
  },
};

/** A global element in the shape the builder knows from pages */
export async function getDocument(kind: DocumentKind, id: string): Promise<Page> {
  if (kind === 'page') return (await api.pages.get(id)).page;
  const { globalElement: element } = await api.globalElements.get(id);
  return {
    ...element,
    type: 'global',
    slug: '',
    published: true,
    isHomepage: false,
    authorId: element.createdBy,
  };
}
