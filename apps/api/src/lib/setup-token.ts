// PagePress v0.0.28 - 2026-12-30
// Until the first account exists, only somebody who can read the server log may create it

import { randomBytes, timingSafeEqual } from 'crypto';
import { env } from './env.js';
import { hashToken } from './tokens.js';

let token = env.SETUP_TOKEN;

export function getSetupToken(): string {
  token ??= randomBytes(8).toString('hex');
  return token;
}

export function isSetupToken(candidate: string): boolean {
  return timingSafeEqual(Buffer.from(hashToken(candidate)), Buffer.from(hashToken(getSetupToken())));
}
