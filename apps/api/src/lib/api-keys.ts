// Keys of the public API. A key is shown once; only its SHA-256 hash is stored, which is enough for
// 256 random bits. What a key may do is what it was given AND what its creator may still do

import { createHash, randomBytes, randomUUID } from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { apiKeyInputSchema, isKeyPermission, type ApiKeyInput, type ApiKeySummary, type Permission } from '@pagepress/types';
import { db } from './db.js';
import { apiKeys, users, type ApiKeyRow } from './schema.js';
import { resolveRole, type Actor } from './permissions.js';
import { pluginPermissionNames } from './plugins/permission-registry.js';
import { badRequest, forbidden, notFound } from './errors.js';
import type { SessionUser } from './auth.js';

export const KEY_START = 'pp_';
/** How often `lastUsedAt` is written at most */
const LAST_USED_MS = 60_000;

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export const grantablePermissions = (actor: Actor): string[] =>
  actor.permissions.filter((name) => isKeyPermission(name, pluginPermissionNames()));

export async function createApiKey(actor: SessionUser, input: ApiKeyInput): Promise<{ id: string; key: string }> {
  const data = apiKeyInputSchema.parse(input);
  const allowed = new Set(grantablePermissions(actor));
  const refused = data.permissions.filter((name) => !allowed.has(name));
  if (refused.length > 0) throw forbidden(`A key cannot be given: ${refused.join(', ')}`);
  const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
  if (expiresAt && expiresAt.getTime() <= Date.now()) throw badRequest('The end date is in the past');

  const key = KEY_START + randomBytes(32).toString('base64url');
  const id = randomUUID();
  await db.insert(apiKeys).values({
    id, name: data.name, prefix: key.slice(0, 10), keyHash: hashKey(key), permissions: [...new Set(data.permissions)],
    rateLimit: data.rateLimit, expiresAt, createdBy: actor.id, createdAt: new Date(),
  });
  return { id, key };
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

export async function listApiKeys(): Promise<ApiKeySummary[]> {
  const rows = await db.select({ key: apiKeys, username: users.username }).from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.createdBy)).orderBy(desc(apiKeys.createdAt));
  return rows.map(({ key, username }) => ({
    id: key.id, name: key.name, prefix: key.prefix, permissions: key.permissions, rateLimit: key.rateLimit,
    expiresAt: iso(key.expiresAt), lastUsedAt: iso(key.lastUsedAt), createdAt: key.createdAt.toISOString(), createdBy: username,
  }));
}

export async function deleteApiKey(id: string): Promise<string> {
  const [row] = await db.delete(apiKeys).where(eq(apiKeys.id, id)).returning({ name: apiKeys.name });
  if (!row) throw notFound('Key not found');
  return row.name;
}

export interface KeyLogin {
  key: ApiKeyRow;
  /** The creator, with no more permissions than the key has */
  user: SessionUser;
}

export async function loginWithKey(secret: string, now = new Date()): Promise<KeyLogin | null> {
  if (!secret.startsWith(KEY_START) || secret.length > 100) return null;
  const [key] = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, hashKey(secret)));
  if (!key || (key.expiresAt && key.expiresAt <= now)) return null;
  const [owner] = await db.select().from(users).where(eq(users.id, key.createdBy));
  if (!owner) return null;
  const { roleName, permissions } = await resolveRole(owner);
  const given = new Set(key.permissions);
  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > LAST_USED_MS) {
    await db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));
  }
  return {
    key,
    user: {
      id: owner.id, username: `${owner.username} (API key ${key.name})`, email: owner.email, role: owner.role,
      roleId: owner.roleId, roleName, createdAt: owner.createdAt, adminLanguage: owner.adminLanguage,
      permissions: permissions.filter((name): name is Permission => given.has(name)),
    },
  };
}
