// PagePress v0.0.37 - 2026-12-30
// Invite management routes — generate, list, validate, and use invite links

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { invites, users } from '../lib/schema.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { notFound, badRequest } from '../lib/errors.js';
import { audit } from '../lib/activity-log.js';
import { assertCanGrant, resolveAssignment, resolvePermissions } from '../lib/permissions.js';
import { createToken, hashToken } from '../lib/tokens.js';
import { AUTH_RATE_LIMIT, emailSchema } from '../lib/validation.js';
import { canSendEmail, linkBase, sendEmail } from '../lib/email.js';

const createInviteSchema = z.strictObject({
  email: emailSchema.optional(),
  role: z.enum(['admin', 'editor', 'viewer']).optional(),
  roleId: z.string().nullable().optional(),
  expiresInHours: z.number().int().min(1).max(720).default(72),
  /** Email the link to `email` */
  send: z.boolean().default(false),
});

/** Refused before anything is stored, so that no invite is left behind */
async function sendableBase(origin: string): Promise<string> {
  const base = await canSendEmail() ? await linkBase(origin) : null;
  if (!base) throw badRequest('Email cannot be sent. Set up the email server and the Site URL, or copy the link');
  return base;
}

async function sendInvite(base: string, to: string, inviter: string, token: string): Promise<void> {
  await sendEmail({ to, template: 'invite', data: { inviter, link: `${base}/pp-admin/register?invite=${token}` } });
}

export async function invitesRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * GET /invites - List all invites
   */
  fastify.get('/', { preHandler: [requireAuth, requirePermission('invites.read')] }, async (_request, reply) => {
    const inviteList = await db
      .select({
        id: invites.id,
        email: invites.email,
        role: invites.role,
        roleId: invites.roleId,
        usedAt: invites.usedAt,
        usedBy: invites.usedBy,
        createdBy: invites.createdBy,
        expiresAt: invites.expiresAt,
        createdAt: invites.createdAt,
      })
      .from(invites)
      .orderBy(desc(invites.createdAt));

    // Join creator usernames
    const creatorIds = [...new Set(inviteList.map((i) => i.createdBy))];
    const creators = creatorIds.length > 0
      ? await db.select({ id: users.id, username: users.username }).from(users)
      : [];
    const creatorMap = new Map(creators.map((c) => [c.id, c.username]));

    // The token itself is only known when the invite is created
    const enriched = inviteList.map((inv) => ({
      ...inv,
      createdByUsername: creatorMap.get(inv.createdBy) ?? 'unknown',
    }));

    return reply.send({ success: true, data: { invites: enriched } });
  });

  /**
   * POST /invites - Create a new invite link
   */
  fastify.post('/', { preHandler: [requireAuth, requirePermission('invites.create')] }, async (request, reply) => {
    const parsed = createInviteSchema.parse(request.body);

    const assignment = await resolveAssignment(parsed);
    assertCanGrant(request.user!, await resolvePermissions(assignment));
    if (parsed.send && !parsed.email) throw badRequest('Enter the email address to send the invite to');
    const base = parsed.send ? await sendableBase(`${request.protocol}://${request.host}`) : null;

    const token = createToken();
    const inviteId = randomUUID();
    const expiresAt = new Date(Date.now() + parsed.expiresInHours * 60 * 60 * 1000);

    await db.insert(invites).values({
      id: inviteId,
      token: hashToken(token),
      email: parsed.email ?? null,
      ...assignment,
      createdBy: request.user!.id,
      expiresAt,
      createdAt: new Date(),
    });

    if (base) await sendInvite(base, parsed.email!, request.user!.username, token);

    await audit(request, 'invite.create', { type: 'invite', id: inviteId, name: parsed.email ?? 'open invite' }, { ...assignment, expiresInHours: parsed.expiresInHours });

    return reply.status(201).send({
      success: true,
      data: {
        invite: {
          id: inviteId,
          token,
          email: parsed.email ?? null,
          ...assignment,
          expiresAt,
          createdAt: new Date(),
          sent: !!base,
        },
      },
    });
  });

  /**
   * POST /invites/:id/link - A new link for an open invite. Only a hash of the token is stored,
   * so the old link cannot be shown again: it stops working
   */
  fastify.post('/:id/link', { preHandler: [requireAuth, requirePermission('invites.create')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);
    const [invite] = await db.select().from(invites).where(eq(invites.id, id)).limit(1);
    if (!invite) throw notFound('Invite not found');
    if (invite.usedAt) throw badRequest('This invite has already been used');
    if (invite.expiresAt <= new Date()) throw badRequest('This invite has expired');
    assertCanGrant(request.user!, await resolvePermissions(invite));
    const { send } = z.strictObject({ send: z.boolean().default(false) }).parse(request.body ?? {});
    if (send && !invite.email) throw badRequest('This invite has no email address');
    const base = send ? await sendableBase(`${request.protocol}://${request.host}`) : null;

    const token = createToken();
    await db.update(invites).set({ token: hashToken(token) }).where(eq(invites.id, id));
    if (base) await sendInvite(base, invite.email!, request.user!.username, token);
    await audit(request, 'invite.link', { type: 'invite', id, name: invite.email ?? 'open invite' });

    return reply.send({ success: true, data: { token } });
  });

  /**
   * GET /invites/validate/:token - Validate an invite token (public, no auth)
   */
  fastify.get('/validate/:token', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const { token } = z.object({ token: z.string() }).parse(request.params);

    const result = await db
      .select()
      .from(invites)
      .where(eq(invites.token, hashToken(token)))
      .limit(1);

    if (result.length === 0) {
      throw notFound('Invalid invite link');
    }

    const invite = result[0]!;

    if (invite.usedAt) {
      throw badRequest('This invite has already been used');
    }

    if (invite.expiresAt <= new Date()) {
      throw badRequest('This invite has expired');
    }

    return reply.send({
      success: true,
      data: {
        invite: {
          email: invite.email,
          role: invite.role,
          expiresAt: invite.expiresAt,
        },
      },
    });
  });

  /**
   * DELETE /invites/:id - Delete an invite
   */
  fastify.delete('/:id', { preHandler: [requireAuth, requirePermission('invites.delete')] }, async (request, reply) => {
    const { id } = z.object({ id: z.string() }).parse(request.params);

    const existing = await db.select().from(invites).where(eq(invites.id, id)).limit(1);
    if (existing.length === 0) throw notFound('Invite not found');

    await db.delete(invites).where(eq(invites.id, id));

    await audit(request, 'invite.delete', { type: 'invite', id: id });

    return reply.send({ success: true, data: { message: 'Invite deleted' } });
  });
}
