// Links sent by email: a new password and a new email address. Only a hash of a token is stored, a link
// works once and for 60 minutes

import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from './db.js';
import { accountTokens, sessions, users } from './schema.js';
import { addJob, defineJob } from './jobs.js';
import { linkBase, sendEmail } from './email.js';
import { createToken, hashToken } from './tokens.js';
import { hashPassword } from './password.js';
import { badRequest, conflict } from './errors.js';

export const LINK_MINUTES = 60;
/** At most one reset email to an address in this time, so that nobody can flood a mailbox */
const RESET_PAUSE_MS = 2 * 60_000;
const RESET_JOB = 'account.reset';
const INVALID_LINK = 'This link is not valid any more. Ask for a new one';

async function createAccountToken(userId: string, kind: 'reset' | 'email', email?: string): Promise<string> {
  const token = createToken();
  const now = new Date();
  // An older link stops working
  await db.batch([
    db.delete(accountTokens).where(and(eq(accountTokens.userId, userId), eq(accountTokens.kind, kind))),
    db.insert(accountTokens).values({
      id: hashToken(token), userId, kind, email: email ?? null,
      expiresAt: new Date(now.getTime() + LINK_MINUTES * 60_000), createdAt: now,
    }),
  ]);
  return token;
}

/**
 * Queue the request. The route does the same whether the address exists or not, so neither the
 * answer nor its time tells them apart
 */
export async function requestPasswordReset(email: string, origin: string): Promise<void> {
  await addJob(RESET_JOB, { email, origin }, { uniqueKey: `reset:${hashToken(email)}` });
}

async function sendReset(payload: unknown): Promise<void> {
  const { email, origin } = payload as { email: string; origin: string };
  const [user] = await db.select({ id: users.id, username: users.username, email: users.email })
    .from(users).where(eq(users.email, email));
  if (!user) return;
  const recent = await db.select({ id: accountTokens.id }).from(accountTokens).where(and(
    eq(accountTokens.userId, user.id), eq(accountTokens.kind, 'reset'),
    gt(accountTokens.createdAt, new Date(Date.now() - RESET_PAUSE_MS)),
  ));
  if (recent.length > 0) return;

  const base = await linkBase(origin);
  if (!base) throw new Error('No password reset email was sent: set the Site URL in the settings');
  const token = await createAccountToken(user.id, 'reset');
  await sendEmail({
    to: user.email, template: 'passwordReset',
    data: { username: user.username, link: `${base}/pp-admin/reset-password?token=${token}` },
  });
}

/** Set the password with a reset link, and end all sessions */
export async function resetPassword(token: string, password: string, now = new Date()): Promise<string> {
  const id = hashToken(token);
  const valid = and(eq(accountTokens.id, id), eq(accountTokens.kind, 'reset'), gt(accountTokens.expiresAt, now));
  const [found] = await db.select({ userId: accountTokens.userId }).from(accountTokens).where(valid);
  if (!found) throw badRequest(INVALID_LINK);

  const passwordHash = await hashPassword(password);
  // Checked again in the statement: the link works once, also for two requests at the same time
  const owner = sql`(SELECT user_id FROM ${accountTokens} WHERE id = ${id} AND kind = 'reset' AND expires_at > ${Math.floor(now.getTime() / 1000)})`;
  const [updated] = await db.batch([
    db.update(users)
      .set({ passwordHash, failedLoginAttempts: 0, lockedAt: null, updatedAt: now })
      .where(sql`${users.id} = ${owner}`),
    db.delete(sessions).where(sql`${sessions.userId} = ${owner}`),
    db.delete(accountTokens).where(eq(accountTokens.userId, found.userId)),
  ]);
  if (updated.rowsAffected === 0) throw badRequest(INVALID_LINK);
  return found.userId;
}

/** Ask the new address to confirm, and tell the old one */
export async function requestEmailChange(
  user: { id: string; username: string; email: string }, email: string, origin: string,
): Promise<void> {
  const base = await linkBase(origin);
  if (!base) throw badRequest('Set the Site URL in the settings, so that the confirmation link can be sent');
  const token = await createAccountToken(user.id, 'email', email);
  await sendEmail({
    to: email, template: 'emailConfirm',
    data: { username: user.username, email, link: `${base}/pp-admin/confirm-email?token=${token}` },
  });
  await sendEmail({ to: user.email, template: 'emailChanged', data: { username: user.username, email } });
}

/** Returns the user and the new address */
export async function confirmEmail(token: string, now = new Date()): Promise<{ userId: string; email: string }> {
  const id = hashToken(token);
  const [found] = await db.select().from(accountTokens)
    .where(and(eq(accountTokens.id, id), eq(accountTokens.kind, 'email'), gt(accountTokens.expiresAt, now)));
  if (!found?.email) throw badRequest(INVALID_LINK);
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, found.email));
  if (taken) throw conflict('Email already registered');

  const [updated] = await db.batch([
    db.update(users).set({ email: found.email, updatedAt: now })
      .where(and(eq(users.id, found.userId), sql`EXISTS (SELECT 1 FROM ${accountTokens} WHERE id = ${id})`)),
    // Also reset links that went to the old address
    db.delete(accountTokens).where(eq(accountTokens.userId, found.userId)),
  ]);
  if (updated.rowsAffected === 0) throw badRequest(INVALID_LINK);
  return { userId: found.userId, email: found.email };
}

export function defineAccountJobs(): void {
  defineJob(RESET_JOB, { handler: sendReset });
}
