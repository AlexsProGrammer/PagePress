// PagePress v0.0.28 - 2026-12-30
// Authentication routes — login delays, password policy, own sessions

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ADMIN_LANGUAGES, SITE_STARTS, USERNAME_PATTERN, settingsShape, type UserRole } from '@pagepress/types';
import { eq, or, and, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '../lib/db.js';
import { defaultHomePageInsert } from '../lib/seed.js';
import { users, invites, siteSettings } from '../lib/schema.js';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../lib/password.js';
import { createSession, deleteSession, deleteUserSessions, listSessions, renewSession, getSessionUser } from '../lib/auth.js';
import { clearSessionCookie, setSessionCookie } from '../lib/session-cookie.js';
import { startAttempt, clearAttempts } from '../lib/login-throttle.js';
import { getSetupToken, isSetupToken } from '../lib/setup-token.js';
import { hashToken } from '../lib/tokens.js';
import { AUTH_RATE_LIMIT, emailSchema } from '../lib/validation.js';
import { requireAuth, SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { env } from '../lib/env.js';
import { resolveRole } from '../lib/permissions.js';
import { badRequest, conflict, unauthorized, tooManyRequests, forbidden, notFound } from '../lib/errors.js';
import { logActivity } from '../lib/activity-log.js';
import { hooks } from '../lib/hooks.js';
import { clearSettingsCache } from '../lib/settings-service.js';
import { confirmEmail, requestEmailChange, requestPasswordReset, resetPassword } from '../lib/account.js';
import { canSendEmail } from '../lib/email.js';
import { accountTokens } from '../lib/schema.js';

/**
 * Registration request schema
 */
const registerSchema = z.strictObject({
  username: z.string().min(3).max(50).regex(USERNAME_PATTERN, 'Username can only contain letters, numbers, underscores, and hyphens'),
  email: emailSchema,
  password: z.string().min(8).max(128),
  /** Only for the first account */
  setupToken: z.string().max(200).optional(),
  inviteToken: z.string().optional(),
  // Only used for the first account
  siteName: z.string().min(1).max(100).optional(),
  language: settingsShape.language.optional(),
  siteUrl: settingsShape.siteUrl.optional(),
  startWith: z.enum(SITE_STARTS).optional(),
  // What a starter page asks for beyond the site's name and the email address
  startValues: z.strictObject({ phone: z.string().max(200).optional(), address: z.string().max(200).optional() }).optional(),
});

/**
 * Login request schema — accepts email or username
 */
const loginSchema = z.strictObject({
  identifier: z.string().min(1).max(255),
  password: z.string().min(1),
});

/** Compared against for unknown users, so that they take as long as known ones */
const dummyHash = hashPassword(randomUUID());

/**
 * Register authentication routes
 */
export async function authRoutes(fastify: FastifyInstance): Promise<void> {
  /**
   * POST /auth/register
   * Create a new user account
   */
  fastify.post('/register', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const parsed = registerSchema.parse(request.body);
    const { username, email, password, setupToken, inviteToken, siteName, language, siteUrl, startWith, startValues } = parsed;

    // Validate password strength beyond Zod min length
    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      throw badRequest('Password does not meet requirements', { password: strength.errors });
    }

    // Check if this is the first user (will be admin)
    const userCount = await db.select({ id: users.id }).from(users).limit(1);
    const isFirstUser = userCount.length === 0;

    // After first-time setup, registration requires an invite token
    if (!isFirstUser && !inviteToken) {
      throw forbidden('Registration is closed. An invite link is required to create an account.');
    }

    if (isFirstUser && !isSetupToken(setupToken ?? '')) {
      throw forbidden('The setup token is missing or wrong. You find it in the server log.');
    }

    // Validate invite token if provided
    let inviteRole: 'admin' | 'editor' | 'viewer' = 'editor';
    let inviteRecord: typeof invites.$inferSelect | null = null;
    if (inviteToken) {
      const invResult = await db.select().from(invites).where(eq(invites.token, hashToken(inviteToken))).limit(1);
      if (invResult.length === 0) throw badRequest('Invalid invite token');
      inviteRecord = invResult[0]!;
      if (inviteRecord.usedAt) throw badRequest('This invite has already been used');
      if (inviteRecord.expiresAt <= new Date()) throw badRequest('This invite has expired');
      if (inviteRecord.email && inviteRecord.email !== email) {
        throw badRequest('This invite is for a different email address');
      }
      inviteRole = inviteRecord.role as 'admin' | 'editor' | 'viewer';
    }

    // Check if email already exists
    const existingEmail = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existingEmail.length > 0) {
      throw conflict('Email already registered');
    }

    // Check if username already exists
    const existingUsername = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (existingUsername.length > 0) {
      throw conflict('Username already taken');
    }

    // Hash password and create user
    const passwordHash = await hashPassword(password);
    const userId = randomUUID();
    const now = new Date();

    // Determine user role (super_admin for first user, otherwise from invite)
    const userRole: UserRole = isFirstUser ? 'super_admin' : inviteRole;

    const roleId = inviteRecord?.roleId ?? null;

    // Checked again inside the transaction: two requests must not both become the first
    // user or use the same invite
    const allowed = inviteRecord
      ? sql`EXISTS (SELECT 1 FROM ${invites} WHERE id = ${inviteRecord.id} AND used_at IS NULL)`
      : sql`NOT EXISTS (SELECT 1 FROM ${users})`;
    const created = sql`EXISTS (SELECT 1 FROM ${users} WHERE id = ${userId})`;
    const seconds = Math.floor(now.getTime() / 1000);

    const insertUser = db.run(sql`INSERT INTO ${users}
        (id, username, email, password_hash, role, role_id, created_at, updated_at)
      SELECT ${userId}, ${username}, ${email}, ${passwordHash}, ${userRole}, ${roleId}, ${seconds}, ${seconds}
      WHERE ${allowed}`);

    const saveSetting = (key: string, value: unknown) =>
      db.run(sql`INSERT INTO ${siteSettings} (key, value, updated_at)
        SELECT ${key}, ${sql.param(value, siteSettings.value)}, ${seconds}
        WHERE ${created}
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`);

    // batch() is one transaction: the account exists only with everything that belongs to it
    const [insertedUser] = await db.batch([
      insertUser,
      // Mark invite as used
      ...(inviteRecord
        ? [db.update(invites).set({ usedAt: now, usedBy: userId }).where(and(eq(invites.id, inviteRecord.id), created))]
        : []),
      // First-time setup: homepage, site name and the setup flag
      ...(isFirstUser
        ? [
            defaultHomePageInsert(db, userId, startWith, { ...startValues, company_name: siteName ?? '', email }),
            ...(siteName ? [saveSetting('siteTitle', siteName)] : []),
            ...(language ? [saveSetting('language', language)] : []),
            ...(siteUrl ? [saveSetting('siteUrl', siteUrl)] : []),
            saveSetting('setupComplete', true),
          ]
        : []),
    ]);

    clearSettingsCache();

    if (insertedUser.rowsAffected === 0) {
      throw inviteRecord
        ? conflict('This invite has already been used')
        : forbidden('Registration is closed. An invite link is required to create an account.');
    }

    // Create session with metadata
    const session = await createSession({
      userId,
      userAgent: request.headers['user-agent'],
      ipAddress: request.ip,
    });

    setSessionCookie(reply, session.token, session.expiresAt);

    const account = { id: userId, username, email, role: userRole, roleId, createdAt: now };
    await hooks.actions.emit('user.created', {
      created: account, user: account, via: isFirstUser ? 'setup' : 'invite', ip: request.ip,
    });

    return reply.status(201).send({
      success: true,
      data: {
        user: {
          id: userId, username, email, role: userRole, roleId,
          ...(await resolveRole({ role: userRole, roleId })),
        },
      },
    });
  });

  /**
   * POST /auth/login
   * Authenticate user and create session
   */
  fastify.post('/login', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const { identifier, password } = loginSchema.parse(request.body);
    // Usernames cannot contain "@", and emails are stored in lower case
    const lowered = identifier.toLowerCase();

    const [user] = await db
      .select()
      .from(users)
      .where(or(eq(users.email, lowered), eq(users.username, identifier)))
      .limit(1);

    // Unknown names are delayed and answered like known ones, so neither tells them apart
    const account = user?.id ?? lowered;
    const wait = startAttempt(account, request.ip);
    if (wait > 0) {
      throw tooManyRequests(`Too many failed logins. Try again in ${wait} seconds.`);
    }

    const isValid = await verifyPassword(password, user?.passwordHash ?? await dummyHash);

    if (!user || !isValid) {
      if (user) {
        // Shown in the user list. It does not lock the account
        const count = sql`${users.failedLoginAttempts} + 1`;
        await db.update(users).set({
          failedLoginAttempts: count,
          lockedAt: sql`CASE WHEN ${count} >= ${env.MAX_FAILED_LOGINS} THEN unixepoch() ELSE ${users.lockedAt} END`,
          updatedAt: new Date(),
        }).where(eq(users.id, user.id));
      }
      request.log.warn({ identifier, ip: request.ip }, 'Failed login');
      throw unauthorized('Invalid credentials');
    }

    clearAttempts(account, request.ip);
    if (user.failedLoginAttempts > 0 || user.lockedAt) {
      await db
        .update(users)
        .set({ failedLoginAttempts: 0, lockedAt: null, updatedAt: new Date() })
        .where(eq(users.id, user.id));
    }

    // Create session with metadata
    const session = await createSession({
      userId: user.id,
      userAgent: request.headers['user-agent'],
      ipAddress: request.ip,
    });

    setSessionCookie(reply, session.token, session.expiresAt);

    await hooks.actions.emit('user.login', {
      user: {
        id: user.id, username: user.username, email: user.email, role: user.role, roleId: user.roleId,
        createdAt: user.createdAt,
      },
      ip: request.ip,
    });

    return reply.send({
      success: true,
      data: {
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          roleId: user.roleId,
          ...(await resolveRole(user)),
        },
      },
    });
  });

  /**
   * POST /auth/logout
   * Destroy session and clear cookie
   */
  fastify.post('/logout', { preHandler: [requireAuth] }, async (request, reply) => {
    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'user.logout',
      entityType: 'user',
      entityId: request.user!.id,
      entityName: request.user!.username,
      ipAddress: request.ip,
    });

    await deleteSession(request.sessionId!);
    clearSessionCookie(reply);

    return reply.send({ success: true, data: { message: 'Logged out' } });
  });

  /**
   * GET /auth/sessions
   * Where the current user is logged in
   */
  fastify.get('/sessions', { preHandler: [requireAuth] }, async (request, reply) => {
    return reply.send({
      success: true,
      data: { sessions: await listSessions(request.user!.id, request.sessionId!) },
    });
  });

  /**
   * DELETE /auth/sessions
   * Log out everywhere else
   */
  fastify.delete('/sessions', { preHandler: [requireAuth] }, async (request, reply) => {
    const { rowsAffected } = await deleteUserSessions(request.user!.id, request.sessionId!);

    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'session.revoke_others',
      entityType: 'user',
      entityId: request.user!.id,
      entityName: request.user!.username,
      details: { sessions: rowsAffected },
      ipAddress: request.ip,
    });

    return reply.send({ success: true, data: { ended: rowsAffected } });
  });

  /**
   * DELETE /auth/sessions/:id
   * End one of the current user's sessions
   */
  fastify.delete('/sessions/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = z.strictObject({ id: z.string() }).parse(request.params);

    const own = await listSessions(request.user!.id, request.sessionId!);
    if (!own.some((session) => session.id === id)) throw notFound('Session not found');

    await deleteSession(id);
    if (id === request.sessionId) clearSessionCookie(reply);

    await logActivity({
      userId: request.user!.id,
      username: request.user!.username,
      action: 'session.revoke',
      entityType: 'user',
      entityId: request.user!.id,
      entityName: request.user!.username,
      ipAddress: request.ip,
    });

    return reply.send({ success: true, data: { message: 'Session ended' } });
  });

  /**
   * GET /auth/me
   * Get current authenticated user
   */
  fastify.get('/me', { preHandler: [requireAuth] }, async (request, reply) => {
    return reply.send({
      success: true,
      data: { user: request.user },
    });
  });

  /**
   * POST /auth/refresh
   * Extend session expiration (sliding window)
   */
  fastify.post('/refresh', { preHandler: [requireAuth] }, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE_NAME]!;
    const found = await getSessionUser(token);
    if (!found) throw unauthorized('Session expired');

    const expiresAt = await renewSession(found.session, true) ?? found.session.expiresAt;
    setSessionCookie(reply, token, expiresAt);

    return reply.send({ success: true, data: { expiresAt } });
  });

  /**
   * GET /auth/setup-status
   * Check if first-time setup has been completed (public)
   */
  fastify.get('/setup-status', async (_request, reply) => {
    const userCount = await db.select({ id: users.id }).from(users).limit(1);
    const isSetupComplete = userCount.length > 0;

    return reply.send({
      success: true,
      data: {
        setupComplete: isSetupComplete,
        // Saves copying it from the log while developing
        ...(!isSetupComplete && env.NODE_ENV === 'development' ? { setupToken: getSetupToken() } : {}),
      },
    });
  });

  /**
   * POST /auth/forgot-password (public). The answer is the same whether the address exists or not:
   * everything that differs happens later, in a job
   */
  fastify.post('/forgot-password', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const { email } = z.strictObject({ email: emailSchema }).parse(request.body);
    await requestPasswordReset(email, `${request.protocol}://${request.host}`);
    await logActivity({ userId: null, username: 'visitor', action: 'password.reset_request', entityType: 'user', ipAddress: request.ip });
    return reply.send({ success: true, data: { message: 'If there is an account with this address, an email is on its way' } });
  });

  /**
   * POST /auth/reset-password (public). The link works once, for 60 minutes, and ends all sessions
   */
  fastify.post('/reset-password', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const { token, password } = z.strictObject({ token: z.string().min(1).max(200), password: z.string().min(8).max(128) }).parse(request.body);
    const strength = validatePasswordStrength(password);
    if (!strength.valid) throw badRequest('Password does not meet requirements', { password: strength.errors });

    const userId = await resetPassword(token, password);
    const [user] = await db.select({ username: users.username }).from(users).where(eq(users.id, userId));
    await logActivity({
      userId, username: user!.username, action: 'password.reset', entityType: 'user', entityId: userId,
      entityName: user!.username, ipAddress: request.ip,
    });
    clearSessionCookie(reply);
    return reply.send({ success: true, data: { message: 'The password was changed' } });
  });

  /**
   * POST /auth/confirm-email (public). Sent from the link at the new address
   */
  fastify.post('/confirm-email', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const { token } = z.strictObject({ token: z.string().min(1).max(200) }).parse(request.body);
    const { userId, email } = await confirmEmail(token);
    const [user] = await db.select({ username: users.username }).from(users).where(eq(users.id, userId));
    await logActivity({
      userId, username: user!.username, action: 'email.confirm', entityType: 'user', entityId: userId,
      entityName: user!.username, ipAddress: request.ip,
    });
    return reply.send({ success: true, data: { email } });
  });

  /**
   * PUT /auth/profile
   * Update current user's profile (username, email, password)
   */
  fastify.put('/profile', { preHandler: [requireAuth] }, async (request, reply) => {
    const profileSchema = z.strictObject({
      username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/).optional(),
      email: emailSchema.optional(),
      currentPassword: z.string().min(1).optional(),
      newPassword: z.string().min(8).max(128).optional(),
      adminLanguage: z.enum(ADMIN_LANGUAGES).optional(),
    });

    const parsed = profileSchema.parse(request.body);
    const userId = request.user!.id;

    const current = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (current.length === 0) throw unauthorized('User not found');

    // Require current password for email or password changes
    if ((parsed.email || parsed.newPassword) && !parsed.currentPassword) {
      throw badRequest('Current password is required to change email or password');
    }

    if (parsed.currentPassword) {
      const valid = await verifyPassword(parsed.currentPassword, current[0]!.passwordHash);
      // Not 401, which means that the session is over
      if (!valid) throw badRequest('Current password is incorrect');
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };

    if (parsed.adminLanguage && parsed.adminLanguage !== current[0]!.adminLanguage) updates.adminLanguage = parsed.adminLanguage;

    if (parsed.username && parsed.username !== current[0]!.username) {
      const dup = await db.select({ id: users.id }).from(users).where(eq(users.username, parsed.username)).limit(1);
      if (dup.length > 0) throw conflict('Username already taken');
      updates.username = parsed.username;
    }

    if (parsed.email && parsed.email !== current[0]!.email) {
      const dup = await db.select({ id: users.id }).from(users).where(eq(users.email, parsed.email)).limit(1);
      if (dup.length > 0) throw conflict('Email already registered');
      updates.email = parsed.email;
    }

    // Where email works, the new address has to be confirmed first
    const pendingEmail = updates.email && await canSendEmail() ? String(updates.email) : undefined;
    if (pendingEmail) delete updates.email;

    if (parsed.newPassword) {
      const strength = validatePasswordStrength(parsed.newPassword);
      if (!strength.valid) {
        throw badRequest('Password does not meet requirements', { password: strength.errors });
      }
      updates.passwordHash = await hashPassword(parsed.newPassword);
    }

    const write = db.update(users).set(updates).where(eq(users.id, userId));
    // Whoever knows the old password is logged out, in the same transaction
    if (parsed.newPassword) {
      await db.batch([write, deleteUserSessions(userId, request.sessionId!), db.delete(accountTokens).where(eq(accountTokens.userId, userId))]);
    } else await write;
    if (pendingEmail) {
      await requestEmailChange(current[0]!, pendingEmail, `${request.protocol}://${request.host}`);
    }

    const changedFields = Object.keys(updates).filter((k) => k !== 'updatedAt');

    await logActivity({
      userId,
      username: request.user!.username,
      action: 'profile.update',
      entityType: 'user',
      entityId: userId,
      entityName: request.user!.username,
      details: { fields: changedFields, ...(pendingEmail ? { emailRequested: true } : {}) },
      ipAddress: request.ip,
    });

    // Return updated user
    const updated = await db
      .select({
        id: users.id, username: users.username, email: users.email,
        role: users.role, roleId: users.roleId, adminLanguage: users.adminLanguage, createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const user = updated[0]!;
    return reply.send({ success: true, data: { user: { ...user, ...(await resolveRole(user)) }, pendingEmail: pendingEmail ?? null } });
  });
}
