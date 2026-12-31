// PagePress v0.0.37 - 2026-12-30
// Roles management routes — CRUD for roles (admin only)

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { roles, users } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { notFound, badRequest, forbidden } from '../lib/errors.js';
import { audit } from '../lib/activity-log.js';
import { assertCanGrant, isKnownPermission } from '../lib/permissions.js';
import { pluginPermissionGroups } from '../lib/plugins/permission-registry.js';
import { listTypes } from '../lib/content-types.js';
import { CONTENT_ACTIONS, contentPermission } from '@pagepress/types';

const permissionsSchema = z
  .record(z.string(), z.boolean())
  .refine((value) => Object.keys(value).every(isKnownPermission), { message: 'Unknown permission' });

const createRoleSchema = z.strictObject({
  name: z.string().min(1).max(50),
  description: z.string().max(255).optional(),
  permissions: permissionsSchema,
});

const updateRoleSchema = z.strictObject({
  name: z.string().min(1).max(50).optional(),
  description: z.string().max(255).nullable().optional(),
  permissions: permissionsSchema.optional(),
});

/** Names of the permissions that are switched on */
function enabled(permissions: Record<string, boolean>): string[] {
  return Object.keys(permissions).filter((name) => permissions[name]);
}

export async function rolesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /roles - List all roles
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('roles.read')] }, async (_request, reply) => {
    const roleList = await db
      .select()
      .from(roles)
      .orderBy(desc(roles.isSystem), roles.name);

    return reply.send({ success: true, data: { roles: roleList } });
  });

  /**
   * GET /roles/plugin-permissions - The permissions of content types and active plugins, for the Roles page
   */
  fastify.get('/plugin-permissions', { preHandler: [requireAuth, requirePermission('roles.read')] }, async (_request, reply) => {
    const content = (await listTypes()).map((type) => ({
      label: `Content: ${type.name}`,
      permissions: CONTENT_ACTIONS.map((action) => ({
        name: contentPermission(type.slug, action), label: action[0]!.toUpperCase() + action.slice(1),
      })),
    }));
    return reply.send({ success: true, data: { groups: [...pluginPermissionGroups(), ...content] } });
  });

  /**
   * GET /roles/:id - Get a role by ID
   */
  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('roles.read')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);

    const result = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
    if (result.length === 0) throw notFound('Role not found');

    return reply.send({ success: true, data: { role: result[0] } });
  });

  /**
   * POST /roles - Create a new role
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('roles.create')] }, async (request, reply) => {
    const parsed = createRoleSchema.parse(request.body);
    assertCanGrant(request.user!, enabled(parsed.permissions));

    // Check name uniqueness
    const existing = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, parsed.name)).limit(1);
    if (existing.length > 0) throw badRequest('A role with this name already exists');

    const roleId = randomUUID();
    const now = new Date();

    await db.insert(roles).values({
      id: roleId,
      name: parsed.name,
      description: parsed.description ?? null,
      permissions: parsed.permissions as Record<string, boolean>,
      isSystem: false,
      createdAt: now,
      updatedAt: now,
    });

    await audit(request, 'role.create', { type: 'role', id: roleId, name: parsed.name });

    const created = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);

    return reply.status(201).send({ success: true, data: { role: created[0] } });
  });

  /**
   * PUT /roles/:id - Update a role
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('roles.update')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const parsed = updateRoleSchema.parse(request.body);

    const existing = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
    if (existing.length === 0) throw notFound('Role not found');

    // System roles are defined in code and rewritten at every start
    if (existing[0]!.isSystem) {
      throw forbidden('System roles cannot be changed');
    }

    const stored = existing[0]!.permissions;
    if (parsed.permissions) {
      assertCanGrant(request.user!, enabled(parsed.permissions).filter((name) => !stored[name]));
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.name !== undefined) updates.name = parsed.name;
    if (parsed.description !== undefined) updates.description = parsed.description;
    if (parsed.permissions !== undefined) {
      // Keep stored entries this version does not know about
      const unknown = Object.fromEntries(Object.entries(stored).filter(([name]) => !isKnownPermission(name)));
      updates.permissions = { ...unknown, ...parsed.permissions };
    }

    await db.update(roles).set(updates).where(eq(roles.id, id));

    await audit(request, 'role.update', { type: 'role', id: id, name: existing[0]!.name });

    const updated = await db.select().from(roles).where(eq(roles.id, id)).limit(1);

    return reply.send({ success: true, data: { role: updated[0] } });
  });

  /**
   * DELETE /roles/:id - Delete a role
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('roles.delete')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);

    const existing = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
    if (existing.length === 0) throw notFound('Role not found');

    if (existing[0]!.isSystem) {
      throw forbidden('Cannot delete system roles');
    }

    // Check if any users are assigned to this role
    const usersWithRole = await db.select({ id: users.id }).from(users).where(eq(users.roleId, id)).limit(1);
    if (usersWithRole.length > 0) {
      throw badRequest('Cannot delete a role that is assigned to users. Reassign users first.');
    }

    await db.delete(roles).where(eq(roles.id, id));

    await audit(request, 'role.delete', { type: 'role', id: id, name: existing[0]!.name });

    return reply.send({ success: true, data: { message: 'Role deleted' } });
  });
}
