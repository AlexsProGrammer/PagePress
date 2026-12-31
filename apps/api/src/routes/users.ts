// PagePress v0.0.28 - 2026-12-30
// Users management routes — CRUD for users (admin only)

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, eq, desc, gt, like, ne, or, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { accountTokens, users, sessions, entries, pages, media, sectionTemplates, globalElements, invites } from '../lib/schema.js';
import { hashPassword, validatePasswordStrength } from '../lib/password.js';
import { deleteUserSessions } from '../lib/auth.js';
import { clearAccount } from '../lib/login-throttle.js';
import { emailSchema } from '../lib/validation.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { notFound, badRequest, conflict, forbidden } from '../lib/errors.js';
import { logActivity } from '../lib/activity-log.js';
import { hooks } from '../lib/hooks.js';
import {
  assertCanGrant, canManage, resolveAssignment, resolvePermissions, type Actor, type RoleHolder,
} from '../lib/permissions.js';

const createUserSchema = z.strictObject({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/),
  email: emailSchema,
  password: z.string().min(8).max(128),
  role: z.enum(['admin', 'editor', 'viewer']).optional(),
  roleId: z.string().nullable().optional(),
});

const updateUserSchema = z.strictObject({
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  email: emailSchema.optional(),
  role: z.enum(['super_admin', 'admin', 'editor', 'viewer']).optional(),
  roleId: z.string().nullable().optional(),
  password: z.string().min(8).max(128).optional(),
});

const deleteUserSchema = z.strictObject({
  /** Who takes over the content. Defaults to the caller. */
  reassignTo: z.string().optional(),
});

/** How many super admins there are, evaluated by the statement that uses it */
const superAdminCount = sql`(SELECT count(*) FROM users WHERE role = 'super_admin')`;

/**
 * What a user owns. Deleting a user hands all of it over.
 */
async function countContent(userId: string) {
  const [pageCount, entryCount, mediaCount, sectionTemplateCount, globalElementCount, inviteCount] = await Promise.all([
    db.$count(pages, eq(pages.authorId, userId)),
    db.$count(entries, eq(entries.authorId, userId)),
    db.$count(media, eq(media.uploadedBy, userId)),
    db.$count(sectionTemplates, eq(sectionTemplates.createdBy, userId)),
    db.$count(globalElements, eq(globalElements.createdBy, userId)),
    db.$count(invites, eq(invites.createdBy, userId)),
  ]);
  return {
    pages: pageCount + entryCount,
    media: mediaCount,
    sectionTemplates: sectionTemplateCount,
    globalElements: globalElementCount,
    invites: inviteCount,
  };
}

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
          lastLoginAt: users.lastLoginAt,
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

    return reply.send({ success: true, data: { user: result[0], content: await countContent(id) } });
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

    await hooks.actions.emit('user.created', {
      created: { id: userId, username: parsed.username, email: parsed.email, ...assignment, createdAt: now },
      user: request.user!,
      via: 'admin',
      ip: request.ip,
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
    if (parsed.role === 'super_admin') {
      // Not a permission: having all permissions is not enough to create an owner
      if (request.user!.role !== 'super_admin') throw forbidden('Only a super admin can create a super admin');
      if (parsed.roleId) throw badRequest('A super admin cannot have a custom role');
      next = { role: 'super_admin', roleId: null };
    } else if (parsed.role || parsed.roleId) {
      next = await resolveAssignment({ role: parsed.role, roleId: parsed.roleId });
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

    // The check is part of the write, so two super admins cannot demote each other at once
    const keepsAnOwner = assignment && assignment.role !== 'super_admin'
      ? or(ne(users.role, 'super_admin'), gt(superAdminCount, 1))
      : undefined;
    const written = await db.update(users).set(updates)
      .where(and(eq(users.id, id), keepsAnOwner))
      .returning({ id: users.id });
    if (written.length === 0) throw conflict('The last super admin cannot be demoted');

    // A reset password or another role counts from now on, not from the next login
    if (parsed.password || assignment) {
      await deleteUserSessions(id, isSelf ? request.sessionId! : undefined);
    }
    // Links sent by email stop working, also those to an address that was replaced
    if (parsed.password || parsed.email) await db.delete(accountTokens).where(eq(accountTokens.userId, id));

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
   * DELETE /users/:id - Delete a user and hand their content over
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('users.delete')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const { reassignTo = request.user!.id } = deleteUserSchema.parse(request.body ?? {});

    if (id === request.user!.id) {
      throw forbidden('Cannot delete your own account');
    }

    const existing = await db.select({ id: users.id, username: users.username, role: users.role, roleId: users.roleId }).from(users).where(eq(users.id, id)).limit(1);
    if (existing.length === 0) throw notFound('User not found');
    const target = existing[0]!;
    await assertCanManage(request.user!, target);

    if (reassignTo === id) throw badRequest('Content cannot be handed to the user being deleted');
    const [heir] = await db.select({ username: users.username }).from(users).where(eq(users.id, reassignTo)).limit(1);
    if (!heir) throw badRequest('The user to hand the content over to does not exist');

    // Every statement has the same condition, so either all of them apply or none does:
    // the target still has the role that was checked, is not the last super admin,
    // and the new owner still exists.
    const allowed = sql`EXISTS (SELECT 1 FROM users WHERE id = ${id} AND role = ${target.role}
        AND (role <> 'super_admin' OR ${superAdminCount} > 1))
      AND EXISTS (SELECT 1 FROM users WHERE id = ${reassignTo})`;

    // batch() is one transaction. Do not use db.transaction(): with libSQL, other writes
    // fail while it is open.
    const results = await db.batch([
      // First, so that the counts are taken before the content moves
      db.run(sql`INSERT INTO activity_logs
          (id, user_id, username, action, entity_type, entity_id, entity_name, details, ip_address, created_at)
        SELECT ${randomUUID()}, ${request.user!.id}, ${request.user!.username}, 'user.delete', 'user',
          ${id}, ${target.username},
          json_object(
            'reassignedTo', ${heir.username},
            'pages', (SELECT count(*) FROM pages WHERE author_id = ${id}) + (SELECT count(*) FROM entries WHERE author_id = ${id}),
            'media', (SELECT count(*) FROM media WHERE uploaded_by = ${id}),
            'sectionTemplates', (SELECT count(*) FROM section_templates WHERE created_by = ${id}),
            'globalElements', (SELECT count(*) FROM global_elements WHERE created_by = ${id}),
            'invites', (SELECT count(*) FROM invites WHERE created_by = ${id})
          ),
          ${request.ip}, unixepoch()
        WHERE ${allowed}`),
      db.update(pages).set({ authorId: reassignTo }).where(and(eq(pages.authorId, id), allowed)),
      db.update(entries).set({ authorId: reassignTo }).where(and(eq(entries.authorId, id), allowed)),
      db.update(media).set({ uploadedBy: reassignTo }).where(and(eq(media.uploadedBy, id), allowed)),
      db.update(sectionTemplates).set({ createdBy: reassignTo }).where(and(eq(sectionTemplates.createdBy, id), allowed)),
      db.update(globalElements).set({ createdBy: reassignTo }).where(and(eq(globalElements.createdBy, id), allowed)),
      db.update(invites).set({ createdBy: reassignTo }).where(and(eq(invites.createdBy, id), allowed)),
      db.delete(sessions).where(and(eq(sessions.userId, id), allowed)),
      db.delete(users).where(and(eq(users.id, id), allowed)).returning({ id: users.id }),
    ]);

    if (results[8].length === 0) {
      throw conflict('The user was not deleted: the last super admin cannot be removed, or the account changed');
    }
    await hooks.actions.emit('user.deleted', {
      deleted: { id, username: target.username }, reassignedTo: reassignTo, user: request.user!, ip: request.ip,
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
    clearAccount(id);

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
