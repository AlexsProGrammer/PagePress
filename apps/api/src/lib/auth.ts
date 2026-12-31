// PagePress v0.0.28 - 2026-12-30
// Authentication session management utilities.
// A "token" is what the cookie holds, a session "id" is its hash, which the database holds.

import { and, desc, eq, gt, lt, ne } from 'drizzle-orm';
import { db } from './db.js';
import { sessions, users } from './schema.js';
import { env } from './env.js';
import type { Permission, SessionInfo, UserRole } from '@pagepress/types';
import { resolveRole } from './permissions.js';
import { createToken, hashToken } from './tokens.js';

/** However active the user is, a session ends this long after the login */
export const MAX_SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A stored session
 */
export interface SessionData {
  id: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Safe user data returned with session (never includes passwordHash)
 */
export interface SessionUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  roleId: string | null;
  roleName: string;
  permissions: Permission[];
  /** The language the user chose for the admin, null without a choice */
  adminLanguage: string | null;
  createdAt: Date;
}

/**
 * Options for creating a session
 */
interface CreateSessionOptions {
  userId: string;
  userAgent?: string;
  ipAddress?: string;
}

/** When a session that is used now should end */
function expiryFor(createdAt: Date): Date {
  return new Date(Math.min(
    Date.now() + env.SESSION_MAX_AGE_SECONDS * 1000,
    createdAt.getTime() + MAX_SESSION_LIFETIME_MS,
  ));
}

/**
 * Create a new session. The returned token goes into the cookie and is not stored
 */
export async function createSession(options: CreateSessionOptions): Promise<{ token: string; expiresAt: Date }> {
  const token = createToken();
  const createdAt = new Date();
  const expiresAt = expiryFor(createdAt);

  await db.insert(sessions).values({
    id: hashToken(token),
    userId: options.userId,
    userAgent: options.userAgent ?? null,
    ipAddress: options.ipAddress ?? null,
    expiresAt,
    createdAt,
  });
  // A new session is a login
  await db.update(users).set({ lastLoginAt: createdAt }).where(eq(users.id, options.userId));

  return { token, expiresAt };
}

/**
 * The session for a cookie value and its user, or null. Expired sessions are deleted
 */
export async function getSessionUser(token: string): Promise<{ session: SessionData; user: SessionUser } | null> {
  const [session] = await db
    .select({
      id: sessions.id,
      userId: sessions.userId,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(eq(sessions.id, hashToken(token)))
    .limit(1);

  if (!session) return null;

  if (session.expiresAt <= new Date()) {
    await deleteSession(session.id);
    return null;
  }

  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      roleId: users.roleId,
      adminLanguage: users.adminLanguage,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!user) return null;

  return { session, user: { ...user, ...(await resolveRole(user)) } };
}

/**
 * Extend a session that is in use. Without `force`, only once less than half of its time is
 * left, so that not every request writes. Returns the new end, or null if nothing changed
 */
export async function renewSession(session: SessionData, force = false): Promise<Date | null> {
  const halfLife = (env.SESSION_MAX_AGE_SECONDS * 1000) / 2;
  if (!force && session.expiresAt.getTime() - Date.now() >= halfLife) return null;

  const expiresAt = expiryFor(session.createdAt);
  if (expiresAt <= session.expiresAt) return null;

  await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id));
  return expiresAt;
}

/**
 * The sessions of a user that are still valid, newest first
 */
export async function listSessions(userId: string, currentId: string): Promise<SessionInfo[]> {
  const rows = await db
    .select({
      id: sessions.id,
      userAgent: sessions.userAgent,
      ipAddress: sessions.ipAddress,
      createdAt: sessions.createdAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.createdAt));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    current: row.id === currentId,
  }));
}

/**
 * Delete a session (logout)
 */
export async function deleteSession(sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/**
 * Query that ends the sessions of a user, so that it can be part of a batch
 */
export function deleteUserSessions(userId: string, exceptId?: string) {
  return db.delete(sessions).where(
    and(eq(sessions.userId, userId), exceptId ? ne(sessions.id, exceptId) : undefined),
  );
}

/**
 * Clean up expired sessions
 * Should be called periodically via cron
 */
export async function cleanupExpiredSessions(): Promise<number> {
  const result = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, new Date()));

  return result.rowsAffected ?? 0;
}
