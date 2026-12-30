// PagePress v0.0.31 - 2026-12-30
// Reads and writes the one stored theme

import { eq } from 'drizzle-orm';
import { normalizeTheme, type Theme } from '@pagepress/types';
import { db } from './db.js';
import { themeSettings } from './schema.js';

const THEME_ID = 'default';

async function readStored(): Promise<Record<string, unknown>> {
  const [row] = await db.select().from(themeSettings).where(eq(themeSettings.id, THEME_ID));
  return row?.settings ?? {};
}

export async function getTheme(): Promise<Theme> {
  return normalizeTheme(await readStored());
}

/** Replace parts of the stored theme. `change` gets the stored content, unknown keys included */
export async function updateStoredTheme(
  change: (stored: Record<string, unknown>) => Record<string, unknown>,
): Promise<Theme> {
  const settings = change(await readStored());
  await db.insert(themeSettings)
    .values({ id: THEME_ID, settings, updatedAt: new Date() })
    .onConflictDoUpdate({ target: themeSettings.id, set: { settings, updatedAt: new Date() } });
  return normalizeTheme(settings);
}
