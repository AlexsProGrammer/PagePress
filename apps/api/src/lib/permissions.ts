// PagePress v0.0.21 - 2026-12-30
// Resolves what a user may do, and stops users from handing out more than they have

import { eq } from 'drizzle-orm';
import {
  ALL_PERMISSIONS,
  CONTENT_ACTIONS,
  CONTENT_PERMISSION,
  SYSTEM_ROLES,
  contentPermission,
  isPermission,
  systemRolePermissions,
  type AssignableRole,
  type Permission,
  type UserRole,
} from '@pagepress/types';
import { db } from './db.js';
import { roles } from './schema.js';
import { badRequest, forbidden } from './errors.js';
import { pluginPermissionNames } from './plugins/permission-registry.js';
import { typeSlugs } from './content-types.js';

/** Those of every content type */
const contentPermissions = async () => (await typeSlugs()).flatMap((slug) => CONTENT_ACTIONS.map((action) => contentPermission(slug, action)));

/** The permissions of the core, of the content types and of the active plugins */
const everyPermission = async (): Promise<Permission[]> =>
  [...ALL_PERMISSIONS, ...await contentPermissions() as Permission[], ...pluginPermissionNames() as Permission[]];

export const isKnownPermission = (name: string): boolean =>
  isPermission(name) || CONTENT_PERMISSION.test(name) || pluginPermissionNames().includes(name);

/**
 * The parts of a user that decide the permissions
 */
export interface RoleHolder {
  role: UserRole;
  roleId: string | null;
}

/**
 * A user with resolved permissions
 */
export interface Actor {
  role: UserRole;
  permissions: readonly Permission[];
}

/**
 * super_admin has all. Otherwise a set roleId wins, otherwise the system role.
 */
export async function resolveRole(
  holder: RoleHolder,
): Promise<{ roleName: string; permissions: Permission[] }> {
  if (holder.role === 'super_admin') {
    return { roleName: 'Super Admin', permissions: await everyPermission() };
  }

  if (holder.roleId) {
    const [custom] = await db.select().from(roles).where(eq(roles.id, holder.roleId)).limit(1);
    if (custom) {
      return {
        roleName: custom.name,
        permissions: (await everyPermission()).filter((name) => custom.permissions[name] === true),
      };
    }
  }

  return {
    roleName: SYSTEM_ROLES.find((r) => r.role === holder.role)?.name ?? holder.role,
    // Admins have the permissions of plugins too, other built-in roles do not
    permissions: holder.role === 'admin' ? await everyPermission() : [...systemRolePermissions(holder.role)],
  };
}

export async function resolvePermissions(holder: RoleHolder): Promise<Permission[]> {
  return (await resolveRole(holder)).permissions;
}

/**
 * Throw 403 unless the actor has every one of the permissions
 */
export function assertPermissions(actor: Actor, ...needed: Permission[]): void {
  const missing = needed.filter((name) => !actor.permissions.includes(name));
  if (missing.length > 0) {
    throw forbidden(`Missing permission: ${missing.join(', ')}`);
  }
}

/**
 * Nobody can grant what they do not have
 */
export function assertCanGrant(actor: Actor, granted: readonly string[]): void {
  const extra = granted.filter(isKnownPermission).filter((name) => !(actor.permissions as readonly string[]).includes(name));
  if (extra.length > 0) {
    throw forbidden(`You cannot grant permissions you do not have: ${extra.join(', ')}`);
  }
}

/**
 * Whether the actor may act on a user. Changing the password of a more powerful
 * account would be the same as granting yourself its permissions.
 */
export async function canManage(actor: Actor, target: RoleHolder): Promise<boolean> {
  if (target.role === 'super_admin') return actor.role === 'super_admin';
  const permissions = await resolvePermissions(target);
  return permissions.every((name) => actor.permissions.includes(name));
}

/**
 * Turn the `role` / `roleId` input of users and invites into the stored pair.
 * A custom role wins and keeps `viewer` as the fallback, should the role disappear.
 */
export async function resolveAssignment(input: {
  role?: AssignableRole;
  roleId?: string | null;
}): Promise<{ role: AssignableRole; roleId: string | null }> {
  if (!input.roleId) {
    return { role: input.role ?? 'editor', roleId: null };
  }

  const systemRole = SYSTEM_ROLES.find((r) => r.id === input.roleId);
  if (systemRole) {
    return { role: systemRole.role, roleId: null };
  }

  const [custom] = await db.select({ id: roles.id }).from(roles).where(eq(roles.id, input.roleId)).limit(1);
  if (!custom) throw badRequest('Role not found');

  return { role: 'viewer', roleId: input.roleId };
}
