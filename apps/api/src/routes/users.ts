// PagePress v0.0.18 - 2026-03-01
// Users management routes — CRUD for users (admin only)

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc, like, or, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { users } from '../lib/schema.js';
import { hashPassword, validatePasswordStrength } from '../lib/password.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { notFound, badRequest, conflict, forbidden } from '../lib/errors.js';
import { logActivity } from '../lib/activity-log.js';
import { deleteAllUserSessions } from '../lib/auth.js';
import {
  assertCanGrant, canManage, resolveAssignment, resolvePermissions, type Actor, type RoleHolder,
} from '../lib/permissions.js';

const createUserSchema = z.strictObject({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/),
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  role: z.enum(['admin', 'editor', 'viewer']).optional(),
  roleId: z.string().nullable().optional(),
});

const updateUserSchema = z.strictObject({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  email: z.string().email().max(255).optional(),
  role: z.enum(['admin', 'editor', 'viewer']).optional(),
  roleId: z.string().nullable().optional(),
  password: z.string().min(8).max(128).optional(),
});

const listUsersSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
});

/**
 * Throw 403 if the target has permissions the caller lacks
 */
async function assertCanManage(actor: Actor, target: RoleHolder): Promise<void> {
  if (!(await canManage(actor, target))) {
    throw forbidden('You cannot manage a user who has more permissions than you');
  }
}

export async function usersRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /users - List all users
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('users.read')] }, async (request, reply) => {
    const { page, limit, search } = listUsersSchema.parse(request.query);
    const offset = (page - 1) * limit;

    const conditions = search
      ? or(
          like(users.username, `%${search}%`),
          like(users.email, `%${search}%`),
        )
      : undefined;

    const [userList, countResult] = await Promise.all([
      db
        .select({
          id: users.id,
          username: users.username,
          email: users.email,
          role: users.role,
          roleId: users.roleId,
          avatarUrl: users.avatarUrl,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
          lockedAt: users.lockedAt,
          failedLoginAttempts: users.failedLoginAttempts,
        })
        .from(users)
        .where(conditions)
        .orderBy(desc(users.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)` })
        .from(users)
        .where(conditions),
    ]);

    const total = countResult[0]?.count ?? 0;

    return reply.send({
      success: true,
      data: {
        users: userList,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  });

  /**
   * GET /users/:id - Get user details
   */
  fastify.get('/:id', { preHandler: [requireAuth, requirePermission('users.read')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);

    const result = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        role: users.role,
        roleId: users.roleId,
        avatarUrl: users.avatarUrl,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        lockedAt: users.lockedAt,
        failedLoginAttempts: users.failedLoginAttempts,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (result.length === 0) {
      throw notFound('User not found');
    }

    return reply.send({ success: true, data: { user: result[0] } });
  });

  /**
   * POST /users - Create a new user
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('users.create')] }, async (request, reply) => {
    const parsed = createUserSchema.parse(request.body);

    const strength = validatePasswordStrength(parsed.password);
    if (!strength.valid) {
      throw badRequest('Password does not meet requirements', { password: strength.errors });
    }

    // Check uniqueness
    const existingEmail = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.email)).limit(1);
    if (existingEmail.length > 0) throw conflict('Email already registered');

    const existingUsername = await db.select({ id: users.id }).from(users).where(eq(users.username, parsed.username)).limit(1);
    if (existingUsername.length > 0) throw conflict('Username already taken');

    const assignment = await resolveAssignment(parsed);
    assertCanGrant(request.user!, await resolvePermissions(assignment));

    const passwordHash = await hashPassword(parsed.password);
    const userId = randomUUID();
    const now = new Date();

    await db.insert(users).values({
      id: userId,
      username: parsed.username,
      email: parsed.email,
      passwordHash,
      ...assignment,
      createdAt: now,
      updatedAt: now,
    });

    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'user.create',
      entityType: 'user',
      entityId: userId,
      entityName: parsed.username,
      ipAddress: request.ip,
    });

    return reply.status(201).send({
      success: true,
      data: {
        user: {
          id: userId,
          username: parsed.username,
          email: parsed.email,
          ...assignment,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
  });

  /**
   * PUT /users/:id - Update a user
   */
  fastify.put('/:id', { preHandler: [requireAuth, requirePermission('users.update')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const parsed = updateUserSchema.parse(request.body);

    const existing = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (existing.length === 0) throw notFound('User not found');

    const target = existing[0]!;
    const isSelf = id === request.user!.id;
    if (!isSelf) await assertCanManage(request.user!, target);

    // Sending the role a user already has is not a change
    let next: RoleHolder | null = null;
    if (parsed.role || parsed.roleId) {
      next = await resolveAssignment(parsed);
    } else if (parsed.roleId === null && target.roleId) {
      next = { role: target.role, roleId: null };
    }
    const assignment = next && (next.role !== target.role || next.roleId !== target.roleId) ? next : null;
    if (assignment) {
      if (isSelf) throw forbidden('Cannot change your own role');
      assertCanGrant(request.user!, await resolvePermissions(assignment));
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };

    if (parsed.username && parsed.username !== existing[0]!.username) {
      const dup = await db.select({ id: users.id }).from(users).where(eq(users.username, parsed.username)).limit(1);
      if (dup.length > 0) throw conflict('Username already taken');
      updates.username = parsed.username;
    }

    if (parsed.email && parsed.email !== existing[0]!.email) {
      const dup = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.email)).limit(1);
      if (dup.length > 0) throw conflict('Email already registered');
      updates.email = parsed.email;
    }

    if (assignment) Object.assign(updates, assignment);

    if (parsed.password) {
      const strength = validatePasswordStrength(parsed.password);
      if (!strength.valid) {
        throw badRequest('Password does not meet requirements', { password: strength.errors });
      }
      updates.passwordHash = await hashPassword(parsed.password);
    }

    await db.update(users).set(updates).where(eq(users.id, id));

    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'user.update',
      entityType: 'user',
      entityId: id,
      entityName: existing[0]!.username,
      details: { fields: Object.keys(parsed).filter((k) => parsed[k as keyof typeof parsed] !== undefined) },
      ipAddress: request.ip,
    });

    const updated = await db
      .select({
        id: users.id, username: users.username, email: users.email,
        role: users.role, roleId: users.roleId, avatarUrl: users.avatarUrl,
        createdAt: users.createdAt, updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    return reply.send({ success: true, data: { user: updated[0] } });
  });

  /**
   * DELETE /users/:id - Delete a user
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('users.delete')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);

    if (id === request.user!.id) {
      throw forbidden('Cannot delete your own account');
    }

    const existing = await db.select({ id: users.id, username: users.username, role: users.role, roleId: users.roleId }).from(users).where(eq(users.id, id)).limit(1);
    if (existing.length === 0) throw notFound('User not found');
    await assertCanManage(request.user!, existing[0]!);

    // Kill all sessions for the user
    await deleteAllUserSessions(id);

    await db.delete(users).where(eq(users.id, id));

    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'user.delete',
      entityType: 'user',
      entityId: id,
      entityName: existing[0]!.username,
      ipAddress: request.ip,
    });

    return reply.send({ success: true, data: { message: 'User deleted' } });
  });

  /**
   * POST /users/:id/unlock - Unlock a locked user account
   */
  fastify.post('/:id/unlock', { preHandler: [requireAuth, requirePermission('users.update')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);

    const existing = await db.select({ id: users.id, username: users.username, role: users.role, roleId: users.roleId }).from(users).where(eq(users.id, id)).limit(1);
    if (existing.length === 0) throw notFound('User not found');
    await assertCanManage(request.user!, existing[0]!);

    await db.update(users).set({
      failedLoginAttempts: 0,
      lockedAt: null,
      updatedAt: new Date(),
    }).where(eq(users.id, id));

    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'user.unlock',
      entityType: 'user',
      entityId: id,
      entityName: existing[0]!.username,
      ipAddress: request.ip,
    });

    return reply.send({ success: true, data: { message: 'Account unlocked' } });
  });
}
