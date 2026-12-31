// The signed time a page with a form was made. A message that comes back faster than a person can
// type, or without the signature, is treated as spam

import { createHmac, timingSafeEqual } from 'crypto';
import { env } from './env.js';

export const MIN_SECONDS = 3;
const MAX_AGE_MS = 30 * 86_400_000;

const sign = (formKey: string, time: string) =>
  createHmac('sha256', `pagepress-form:${env.ENCRYPTION_KEY}`).update(`${formKey}:${time}`).digest('base64url');

export function formToken(formKey: string, now = Date.now()): string {
  return `${now}.${sign(formKey, String(now))}`;
}

export function formTokenIsHuman(formKey: string, token: string, now = Date.now()): boolean {
  const [time = '', signature = ''] = token.split('.');
  const expected = Buffer.from(sign(formKey, time));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  const age = now - Number(time);
  return age >= MIN_SECONDS * 1000 && age <= MAX_AGE_MS;
}
