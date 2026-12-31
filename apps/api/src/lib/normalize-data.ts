// PagePress v0.0.35 - 2026-12-30
// Changes to stored data that SQL alone cannot make. Runs at every start, after the
// migrations, and changes nothing the second time

import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { upgradeStoredTheme, uploadUrl } from '@pagepress/types';
import type { DatabaseInstance } from './db.js';
import {
  entries, entryRevisions, globalElementRevisions, globalElements, invites, media, pageRevisions, pageSettings, pages,
  sectionTemplates, siteSettings, themeSettings, users,
} from './schema.js';
import { refreshMediaCache } from './media-library.js';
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

/**
 * The text of an exact address: followed by nothing that could continue a file name.
 * `http://localhost:3000/uploads/a.png` does not match `…/a.png.bak`
 */
function exactAddress(url: string): RegExp {
  return new RegExp(`${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w%.~-])`, 'g');
}

/** The stored JSON with the address changed, or null if the address is not in it */
function rewriteJson(value: unknown, oldUrl: string, newUrl: string): Record<string, unknown> | null {
  if (!value) return null;
  const text = JSON.stringify(value);
  if (!text.includes(oldUrl)) return null;
  return JSON.parse(text.replace(exactAddress(oldUrl), () => newUrl)) as Record<string, unknown>;
}

/**
 * Uploads are stored as `/uploads/<file>`. Content saved before still has the address of the
 * domain it was made on. Every such address that the library knows is changed to the new form.
 * A page or global element is first saved as a revision, so that its old version can be restored
 */
async function relativeUploadUrls(db: DatabaseInstance): Promise<void> {
  for (const file of await db.select({ id: media.id, filename: media.filename, url: media.url }).from(media)) {
    const relative = uploadUrl(file.filename);
    if (file.url === relative) continue;
    await relativeAddress(db, file.url, relative);
    await db.update(media).set({ url: relative }).where(eq(media.id, file.id));
  }
}

async function relativeAddress(db: DatabaseInstance, oldUrl: string, newUrl: string): Promise<void> {
  for (const page of await db.select().from(pages)) {
    const content = rewriteJson(page.contentJson, oldUrl, newUrl);
    const draft = rewriteJson(page.draftJson, oldUrl, newUrl);
    if (!content && !draft) continue;
    if (content) {
      await db.insert(pageRevisions).values({
        id: randomUUID(),
        pageId: page.id,
        contentJson: page.contentJson!,
        title: page.title,
        kind: 'publish',
        createdBy: null,
        createdAt: new Date(),
      });
    }
    await db.update(pages).set({
      ...(content ? { contentJson: content } : {}),
      ...(draft ? { draftJson: draft } : {}),
    }).where(eq(pages.id, page.id));
  }

  for (const entry of await db.select().from(entries)) {
    const content = rewriteJson(entry.contentJson, oldUrl, newUrl);
    const draft = rewriteJson(entry.draftJson, oldUrl, newUrl);
    const settings = rewriteJson(entry.settings, oldUrl, newUrl);
    if (!content && !draft && !settings) continue;
    if (content) {
      await db.insert(entryRevisions).values({
        id: randomUUID(), pageId: entry.id, contentJson: entry.contentJson!, data: entry.data,
        title: entry.title, kind: 'publish', createdBy: null, createdAt: new Date(),
      });
    }
    await db.update(entries).set({
      ...(content ? { contentJson: content } : {}),
      ...(draft ? { draftJson: draft } : {}),
      ...(settings ? { settings } : {}),
    }).where(eq(entries.id, entry.id));
  }

  for (const element of await db.select().from(globalElements)) {
    const content = rewriteJson(element.contentJson, oldUrl, newUrl);
    const draft = rewriteJson(element.draftJson, oldUrl, newUrl);
    if (!content && !draft) continue;
    if (content) {
      await db.insert(globalElementRevisions).values({
        id: randomUUID(),
        pageId: element.id,
        contentJson: element.contentJson,
        title: element.title,
        kind: 'publish',
        createdBy: null,
        createdAt: new Date(),
      });
    }
    await db.update(globalElements).set({
      ...(content ? { contentJson: content } : {}),
      ...(draft ? { draftJson: draft } : {}),
    }).where(eq(globalElements.id, element.id));
  }

  for (const template of await db.select().from(sectionTemplates)) {
    const content = rewriteJson(template.contentJson, oldUrl, newUrl);
    if (content) await db.update(sectionTemplates).set({ contentJson: content }).where(eq(sectionTemplates.id, template.id));
  }

  for (const row of await db.select().from(pageSettings)) {
    const settings = rewriteJson(row.settings, oldUrl, newUrl);
    if (settings) await db.update(pageSettings).set({ settings }).where(eq(pageSettings.pageId, row.pageId));
  }

  for (const row of await db.select().from(themeSettings)) {
    const settings = rewriteJson(row.settings, oldUrl, newUrl);
    if (settings) await db.update(themeSettings).set({ settings }).where(eq(themeSettings.id, row.id));
  }

  for (const row of await db.select().from(siteSettings)) {
    const value = rewriteJson(row.value, oldUrl, newUrl);
    if (value) await db.update(siteSettings).set({ value }).where(eq(siteSettings.key, row.key));
  }
}

export async function normalizeStoredData(db: DatabaseInstance): Promise<void> {
  await lowerCaseEmails(db);
  await hashInviteTokens(db);
  await upgradeTheme(db);
  await relativeUploadUrls(db);
  // The renderer reads the library from memory, so it is loaded after the addresses are settled
  await refreshMediaCache(db);
}
