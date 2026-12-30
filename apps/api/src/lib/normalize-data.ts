// PagePress v0.0.28 - 2026-12-30
// Changes to stored data that SQL alone cannot make. Runs at every start, after the
// migrations, and changes nothing the second time

import { eq } from 'drizzle-orm';
import { upgradeStoredTheme } from '@pagepress/types';
import type { DatabaseInstance } from './db.js';
import { invites, themeSettings, users } from './schema.js';
import { HASH_PREFIX, hashToken } from './tokens.js';

/**
 * Emails are compared in lower case. Two accounts that only differ in case cannot be
 * converted, and which of them to keep is not for the program to decide
 */
async function lowerCaseEmails(db: DatabaseInstance): Promise<void> {
  const all = await db.select({ id: users.id, username: users.username, email: users.email }).from(users);

  const byEmail = new Map<string, typeof all>();
  for (const user of all) {
    const key = user.email.toLowerCase();
    byEmail.set(key, [...(byEmail.get(key) ?? []), user]);
  }

  const duplicates = [...byEmail].filter(([, owners]) => owners.length > 1);
  if (duplicates.length > 0) {
    const list = duplicates
      .map(([email, owners]) => `${email} (users ${owners.map((u) => u.username).join(', ')})`)
      .join('; ');
    throw new Error(
      `Several accounts have the same email address apart from upper and lower case: ${list}. `
      + 'Nothing was changed. Give all but one of them another address in the "users" table, then start again.',
    );
  }

  for (const [email, [user]] of byEmail) {
    if (user!.email !== email) await db.update(users).set({ email }).where(eq(users.id, user!.id));
  }
}

/** Invite links that were already sent keep working */
async function hashInviteTokens(db: DatabaseInstance): Promise<void> {
  const all = await db.select({ id: invites.id, token: invites.token, email: invites.email }).from(invites);

  for (const invite of all) {
    const token = invite.token.startsWith(HASH_PREFIX) ? invite.token : hashToken(invite.token);
    const email = invite.email?.toLowerCase() ?? null;
    if (token !== invite.token || email !== invite.email) {
      await db.update(invites).set({ token, email }).where(eq(invites.id, invite.id));
    }
  }
}

/** One breakpoint list, `mobileLandscape` renamed, untouched old defaults replaced */
async function upgradeTheme(db: DatabaseInstance): Promise<void> {
  for (const row of await db.select().from(themeSettings)) {
    const settings = upgradeStoredTheme(row.settings);
    if (settings) await db.update(themeSettings).set({ settings }).where(eq(themeSettings.id, row.id));
  }
}

export async function normalizeStoredData(db: DatabaseInstance): Promise<void> {
  await lowerCaseEmails(db);
  await hashInviteTokens(db);
  await upgradeTheme(db);
}
