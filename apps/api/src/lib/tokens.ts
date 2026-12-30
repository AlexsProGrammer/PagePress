// PagePress v0.0.28 - 2026-12-30
// Session IDs and invite tokens are only stored hashed, so a copy of the database cannot log in

import { createHash, randomBytes } from 'crypto';

/** Says that a stored value is already a hash, see normalize-data.ts */
export const HASH_PREFIX = 'sha256:';

/** A new secret for a cookie or a link */
export function createToken(): string {
  return randomBytes(32).toString('hex');
}

/** What the database stores and looks up. No salt is needed: the input is random and long */
export function hashToken(token: string): string {
  return HASH_PREFIX + createHash('sha256').update(token).digest('hex');
}
