// PagePress v0.0.18 - 2026-03-01

/**
 * User roles in the system
 */
export type UserRole = 'super_admin' | 'admin' | 'editor' | 'viewer';

/**
 * User model interface (full, including password hash — internal use only)
 */
export interface User {
  id: string;
  email: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  roleId: string | null;
  avatarUrl: string | null;
  failedLoginAttempts: number;
  lockedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Safe user model — never includes passwordHash.
 * Use this for all API responses and frontend code.
 */
export interface SafeUser {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  roleId?: string | null;
  avatarUrl?: string | null;
  createdAt: Date | string;
}

/**
 * User creation input (without auto-generated fields)
 */
export interface CreateUserInput {
  email: string;
  username: string;
  passwordHash: string;
  role?: UserRole;
}

/**
 * Role model interface
 */
export interface RoleItem {
  id: string;
  name: string;
  description: string | null;
  permissions: Record<string, boolean>;
  isSystem: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * Invite model interface
 */
export interface InviteItem {
  id: string;
  token: string;
  email: string | null;
  role: UserRole;
  roleId?: string | null;
  usedAt: Date | string | null;
  usedBy: string | null;
  createdBy: string;
  createdByUsername?: string;
  expiresAt: Date | string;
  createdAt: Date | string;
}

/**
 * Activity log entry
 */
export interface ActivityLogItem {
  id: string;
  userId: string | null;
  username: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityName: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: Date | string;
}

/**
 * Site setting model interface
 */
export interface SiteSetting {
  key: string;
  value: unknown;
  updatedAt: Date;
}

/**
 * Generic API success response
 */
export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

/**
 * Generic API error response
 */
export interface ApiErrorResponse {
  success: false;
  error: string;
  details?: unknown;
}

/**
 * Union API response type
 */
export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

/**
 * Paginated response wrapper
 */
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** One place where a user is logged in */
export interface SessionInfo {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  /** The session that asked */
  current: boolean;
}

/**
 * Template type for system templates
 */
export type TemplateType = 'header' | 'footer' | 'notfound' | 'custom';

/**
 * Section template category
 */
export type SectionTemplateCategory =
  | 'hero'
  | 'features'
  | 'cta'
  | 'contact'
  | 'testimonials'
  | 'pricing'
  | 'faq'
  | 'footer'
  | 'header'
  | 'content'
  | 'gallery'
  | 'other';

/**
 * Page summary (for list views)
 */
export interface PageSummary {
  id: string;
  title: string;
  slug: string;
  published: boolean;
  type: 'page' | 'post' | 'template';
  templateType?: TemplateType | null;
  headerTemplateId?: string | null;
  footerTemplateId?: string | null;
  authorId: string;
  authorUsername?: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * Page detail (including content)
 */
export interface PageDetail extends PageSummary {
  contentJson: Record<string, unknown> | null;
}

/**
 * Media item
 */
export interface MediaItem {
  id: string;
  filename: string;
  originalName: string;
  url: string;
  mimeType: string;
  size: number;
  altText: string | null;
  uploadedBy: string;
  createdAt: Date | string;
}

/**
 * Site setting entry
 */
export interface SiteSettingEntry {
  key: string;
  value: unknown;
  updatedAt: Date | string;
}

/**
 * Health check response
 */
export interface HealthCheckResponse {
  status: 'ok' | 'error';
  timestamp: string;
  version: string;
  uptime: number;
  database: {
    connected: boolean;
    type: string;
    responseTimeMs: number;
  };
  memory: {
    heapUsed: number;
    heapTotal: number;
    rss: number;
  };
}

/**
 * Section template (library item)
 */
export interface SectionTemplateItem {
  id: string;
  name: string;
  description: string | null;
  category: SectionTemplateCategory;
  contentJson: Record<string, unknown>;
  thumbnail: string | null;
  createdBy: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * Global element (synced across pages)
 */
export interface GlobalElementItem {
  id: string;
  name: string;
  contentJson: Record<string, unknown>;
  createdBy: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * Template variable definition
 */
export interface TemplateVariable {
  name: string;
  defaultValue: string;
  type: 'text' | 'image' | 'url' | 'number';
  description?: string;
}
