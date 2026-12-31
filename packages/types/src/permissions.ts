// PagePress v0.0.21 - 2026-12-30
// The only list of permissions and system roles. API and admin both read it.

import type { UserRole } from './models.js';

/**
 * Permissions grouped for the Roles page
 */
export const PERMISSION_GROUPS = [
  {
    label: 'Pages',
    permissions: [
      { name: 'pages.read', label: 'Read' },
      { name: 'pages.create', label: 'Create' },
      { name: 'pages.update', label: 'Update' },
      { name: 'pages.delete', label: 'Delete' },
      { name: 'pages.publish', label: 'Publish' },
    ],
  },
  {
    label: 'Content types',
    permissions: [{ name: 'types.manage', label: 'Create and change types' }],
  },
  {
    label: 'Media',
    permissions: [
      { name: 'media.read', label: 'Read' },
      { name: 'media.create', label: 'Upload' },
      { name: 'media.update', label: 'Update' },
      { name: 'media.delete', label: 'Delete' },
    ],
  },
  {
    label: 'Templates and global elements',
    permissions: [
      { name: 'templates.read', label: 'Read' },
      { name: 'templates.create', label: 'Create' },
      { name: 'templates.update', label: 'Update' },
      { name: 'templates.delete', label: 'Delete' },
    ],
  },
  {
    label: 'Menus',
    permissions: [{ name: 'menus.update', label: 'Create and change menus' }],
  },
  {
    label: 'Form messages',
    permissions: [
      { name: 'forms.read', label: 'Read' },
      { name: 'forms.update', label: 'Mark read or spam' },
      { name: 'forms.delete', label: 'Delete' },
    ],
  },
  {
    label: 'Members',
    permissions: [
      { name: 'members.read', label: 'Read' },
      { name: 'members.manage', label: 'Invite, change, export and delete' },
    ],
  },
  {
    label: 'Theme',
    permissions: [
      { name: 'theme.read', label: 'Read' },
      { name: 'theme.update', label: 'Update' },
    ],
  },
  {
    label: 'Settings',
    permissions: [
      { name: 'settings.read', label: 'Read' },
      { name: 'settings.update', label: 'Update' },
    ],
  },
  {
    label: 'Users',
    permissions: [
      { name: 'users.read', label: 'Read' },
      { name: 'users.create', label: 'Create' },
      { name: 'users.update', label: 'Update' },
      { name: 'users.delete', label: 'Delete' },
    ],
  },
  {
    label: 'Roles',
    permissions: [
      { name: 'roles.read', label: 'Read' },
      { name: 'roles.create', label: 'Create' },
      { name: 'roles.update', label: 'Update' },
      { name: 'roles.delete', label: 'Delete' },
    ],
  },
  {
    label: 'Invites',
    permissions: [
      { name: 'invites.read', label: 'Read' },
      { name: 'invites.create', label: 'Create' },
      { name: 'invites.delete', label: 'Delete' },
    ],
  },
  {
    label: 'API and webhooks',
    permissions: [{ name: 'api.manage', label: 'Manage API keys and webhooks' }],
  },
  {
    label: 'Import and export',
    permissions: [{ name: 'site.transfer', label: 'Export and import sites' }],
  },
  {
    label: 'Logs',
    permissions: [{ name: 'logs.read', label: 'Read' }],
  },
  {
    label: 'Code',
    permissions: [{ name: 'code.write', label: 'Write custom code' }],
  },
] as const;

export type Permission =
  | typeof PERMISSION_GROUPS[number]['permissions'][number]['name']
  /** The permissions of content types, which are made at runtime */
  | `content.${string}.${'read' | 'create' | 'update' | 'delete' | 'publish'}`;

export const ALL_PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap(
  (group) => group.permissions.map((permission) => permission.name),
);

export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as readonly string[]).includes(value);
}

/**
 * Roles that can be chosen for a user. super_admin is only given to the first user.
 */
export type AssignableRole = Exclude<UserRole, 'super_admin'>;

export interface SystemRole {
  id: string;
  role: AssignableRole;
  name: string;
  description: string;
  permissions: readonly Permission[];
}

export const SYSTEM_ROLES: readonly SystemRole[] = [
  {
    id: 'role_admin',
    role: 'admin',
    name: 'Admin',
    description: 'Full access to all features',
    permissions: ALL_PERMISSIONS,
  },
  {
    id: 'role_editor',
    role: 'editor',
    name: 'Editor',
    description: 'Can manage and publish pages, media and templates',
    permissions: [
      'pages.read', 'pages.create', 'pages.update', 'pages.delete', 'pages.publish',
      'media.read', 'media.create', 'media.update', 'media.delete',
      'templates.read', 'templates.create', 'templates.update', 'templates.delete',
      'menus.update',
      'forms.read', 'forms.update',
      'theme.read',
      'settings.read',
      // Posts are a content type, with permissions of their own
      ...(['read', 'create', 'update', 'delete', 'publish'] as const).map((action) => `content.post.${action}` as const),
    ],
  },
  {
    id: 'role_viewer',
    role: 'viewer',
    name: 'Viewer',
    description: 'Read-only access',
    permissions: ['pages.read', 'media.read', 'templates.read', 'theme.read', 'settings.read', 'content.post.read'],
  },
];

/**
 * Permissions of a built-in role
 */
export function systemRolePermissions(role: UserRole): readonly Permission[] {
  if (role === 'super_admin') return ALL_PERMISSIONS;
  return SYSTEM_ROLES.find((systemRole) => systemRole.role === role)?.permissions ?? [];
}

/**
 * The name of a role as people read it. `roleName` is the name of a custom role and wins
 */
export function roleLabel(role: UserRole, roleName?: string | null): string {
  if (roleName && roleName !== role) return roleName;
  if (role === 'super_admin') return 'Super Admin';
  return SYSTEM_ROLES.find((systemRole) => systemRole.role === role)?.name ?? role;
}
