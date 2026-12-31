// API keys and webhooks: what a key may be allowed to do, and the events a webhook can ask for

import { z } from 'zod';
import { CONTENT_PERMISSION } from './content.js';

/** Only these areas of the core can be given to a key. Users, roles, code, settings and keys themselves cannot */
export const API_KEY_PREFIXES = ['pages.', 'media.', 'forms.', 'members.'] as const;

/** `plugin` are the permissions of the active plugins */
export function isKeyPermission(name: string, plugin: readonly string[] = []): boolean {
  return API_KEY_PREFIXES.some((prefix) => name.startsWith(prefix)) || CONTENT_PERMISSION.test(name) || plugin.includes(name);
}

export const API_KEY_LIMIT_DEFAULT = 300;

export const apiKeyInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  permissions: z.array(z.string().max(120)).min(1).max(500),
  /** Null: no end date */
  expiresAt: z.iso.datetime().nullable().default(null),
  /** Requests per minute */
  rateLimit: z.number().int().min(1).max(10_000).default(API_KEY_LIMIT_DEFAULT),
});
export type ApiKeyInput = z.input<typeof apiKeyInputSchema>;

export interface ApiKeySummary {
  id: string;
  name: string;
  /** The first characters of the key, to tell keys apart */
  prefix: string;
  permissions: string[];
  rateLimit: number;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  createdBy: string;
}

export const WEBHOOK_EVENTS = [
  'page.published', 'page.unpublished', 'page.deleted',
  'entry.published', 'entry.unpublished', 'entry.deleted',
  'media.uploaded', 'media.deleted', 'form.submitted',
] as const;
export type WebhookEvent = typeof WEBHOOK_EVENTS[number];

export const webhookInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  url: z.url({ protocol: /^https?$/ }).max(2000),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  enabled: z.boolean().default(true),
});
export type WebhookInput = z.input<typeof webhookInputSchema>;

export interface WebhookSummary {
  id: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  enabled: boolean;
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  event: string;
  status: 'pending' | 'ok' | 'failed';
  responseStatus: number | null;
  error: string | null;
  attempts: number;
  createdAt: string;
}
