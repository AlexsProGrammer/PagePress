// PagePress v0.0.28 - 2026-12-30
// Slows down password guessing per account and IP address, without locking anybody else out.
// Kept in memory: a restart forgets it.

import { env } from './env.js';

interface Attempts {
  account: string;
  failures: number;
  blockedUntil: number;
  lastAt: number;
}

const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;
/** So that guessing random names cannot fill the memory */
const MAX_ENTRIES = 10_000;

/** Ordered by last use, the oldest first */
const entries = new Map<string, Attempts>();

const keyOf = (account: string, ip: string) => `${ip} ${account}`;

/**
 * Call before checking a password. Returns the seconds to wait, or 0 if it may be checked.
 * The attempt counts as failed until `clearAttempts` is called, so that requests sent at
 * the same time cannot all get through.
 */
export function startAttempt(account: string, ip: string): number {
  const now = Date.now();
  const key = keyOf(account, ip);
  let entry = entries.get(key);
  if (entry && now - entry.lastAt > FORGET_AFTER_MS) entry = undefined;

  if (entry && entry.blockedUntil > now) return Math.ceil((entry.blockedUntil - now) / 1000);

  const failures = (entry?.failures ?? 0) + 1;
  // Free up to MAX_FAILED_LOGINS, then 2, 4, 8, ... seconds
  const over = failures - env.MAX_FAILED_LOGINS;
  const delay = over < 0 ? 0 : Math.min(2 ** (over + 1), env.LOCKOUT_DURATION_SECONDS);

  entries.delete(key);
  entries.set(key, { account, failures, blockedUntil: now + delay * 1000, lastAt: now });
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);

  return 0;
}

/** The password was right */
export function clearAttempts(account: string, ip: string): void {
  entries.delete(keyOf(account, ip));
}

/** Somebody unlocked the account: forget its delays for every address */
export function clearAccount(account: string): void {
  for (const [key, entry] of entries) {
    if (entry.account === account) entries.delete(key);
  }
}
