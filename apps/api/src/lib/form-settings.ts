// Settings of all forms: Turnstile and how long messages are kept

import { eq } from 'drizzle-orm';
import type { FormSettingsInput, FormSettingsView } from '@pagepress/types';
import { db } from './db.js';
import { siteSettings } from './schema.js';
import { decryptSecret, encryptSecret } from './secrets.js';

const KEY = 'forms';

interface Stored {
  turnstileSiteKey: string;
  turnstileSecret?: string;
  retentionDays: number;
  spamDays: number;
}

const DEFAULTS: Stored = { turnstileSiteKey: '', retentionDays: 0, spamDays: 30 };

async function stored(): Promise<Stored> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, KEY));
  return { ...DEFAULTS, ...(row?.value as Partial<Stored> | null) };
}

export async function getFormSettings(): Promise<FormSettingsView> {
  const { turnstileSecret, ...rest } = await stored();
  return { ...rest, hasTurnstileSecret: !!turnstileSecret };
}

/** The secret, when Turnstile is set up with both keys */
export async function turnstileSecret(): Promise<string | null> {
  const { turnstileSiteKey, turnstileSecret: secret } = await stored();
  return turnstileSiteKey && secret ? decryptSecret(secret) : null;
}

export async function saveFormSettings({ turnstileSecret: secret, ...input }: FormSettingsInput): Promise<FormSettingsView> {
  const current = await stored();
  const kept = secret === undefined ? current.turnstileSecret : secret === '' ? undefined : encryptSecret(secret);
  const value: Stored = { ...input, ...(kept && { turnstileSecret: kept }) };
  const updatedAt = new Date();
  await db.insert(siteSettings).values({ key: KEY, value, updatedAt })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt } });
  return getFormSettings();
}
