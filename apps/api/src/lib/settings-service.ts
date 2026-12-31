// PagePress v0.0.29 - 2026-12-30
// The one place that reads and writes the site settings

import { and, eq } from 'drizzle-orm';
import {
  DEFAULT_SETTINGS, settingsShape, type SettingsKey, type SettingsUpdate, type SiteSettings,
} from '@pagepress/types';
import type { Origin } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { hooks } from './hooks.js';
import { pages, siteSettings } from './schema.js';

/** `homepageId` is read from the pages, see getHomepageId() */
export type StoredSettings = Omit<SiteSettings, 'homepageId'>;

let cache: Promise<StoredSettings> | null = null;

function isStoredKey(key: string): key is keyof StoredSettings {
  return key !== 'homepageId' && Object.hasOwn(settingsShape, key);
}

async function loadSettings(): Promise<StoredSettings> {
  const settings: StoredSettings & { homepageId?: string } = structuredClone(DEFAULT_SETTINGS);
  delete settings.homepageId;
  const target = settings as Record<string, unknown>;

  for (const { key, value } of await db.select().from(siteSettings)) {
    if (!isStoredKey(key) || value === null) continue;
    if (key === 'socialLinks' && typeof value === 'object') {
      Object.assign(settings.socialLinks, value);
    } else if (typeof value === typeof DEFAULT_SETTINGS[key]) {
      // A value that no longer passes validation is kept, so that the form can show it
      target[key] = value;
    } else {
      console.warn(`Setting "${key}" has an unexpected type. The default is used, the stored value is kept.`);
    }
  }
  if (!settings.siteTitle) settings.siteTitle = DEFAULT_SETTINGS.siteTitle;
  return settings;
}

/** All stored settings with their defaults. Cached until the next write: do not change the result */
export function getSettings(): Promise<StoredSettings> {
  cache ??= loadSettings().catch((error: unknown) => {
    cache = null;
    throw error;
  });
  return cache;
}

/** Call after every write to the site_settings table */
export function clearSettingsCache(): void {
  cache = null;
}

export async function getHomepageId(): Promise<string> {
  const [homepage] = await db.select({ id: pages.id }).from(pages).where(eq(pages.isHomepage, true)).limit(1);
  return homepage?.id ?? '';
}

export async function getAllSettings(): Promise<SiteSettings> {
  return { ...(await getSettings()), homepageId: await getHomepageId() };
}

/** Whether the page can be chosen as homepage */
export async function canBeHomepage(pageId: string): Promise<boolean> {
  const [page] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.id, pageId), eq(pages.type, 'page'), eq(pages.published, true)))
    .limit(1);
  return page !== undefined;
}

/**
 * Store already validated settings, and move the homepage if `homepageId` is given.
 * All of it is one transaction
 */
export async function saveSettings(updates: SettingsUpdate, origin?: Origin): Promise<void> {
  const { homepageId, ...values } = updates;
  const now = new Date();

  const statements = [
    ...Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => db
        .insert(siteSettings)
        .values({ key, value, updatedAt: now })
        .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt: now } })),
    ...(homepageId
      ? [
          db.update(pages).set({ isHomepage: false, updatedAt: now }).where(eq(pages.isHomepage, true)),
          db.update(pages).set({ isHomepage: true, updatedAt: now }).where(eq(pages.id, homepageId)),
        ]
      : []),
  ];

  const [first, ...rest] = statements;
  if (!first) return;
  await db.batch([first, ...rest]);
  await hooks.actions.emit('settings.updated', { ...origin, keys: Object.keys(updates), reset: false });
}

export async function resetSetting(key: SettingsKey, origin?: Origin): Promise<void> {
  await db.delete(siteSettings).where(eq(siteSettings.key, key));
  await hooks.actions.emit('settings.updated', { ...origin, keys: [key], reset: true });
}
