// Encryption of secrets that must be read again, such as the SMTP password. AES-256-GCM with a key
// from the environment, so a copy of the database alone does not reveal them

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { env } from './env.js';

const PREFIX = 'enc:v1:';
const key = () => createHash('sha256').update(`pagepress-secrets:${env.ENCRYPTION_KEY}`).digest();

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

/** Throws when the key in the environment is not the one it was encrypted with */
export function decryptSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) throw new Error('Not an encrypted value');
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  try {
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('A stored secret cannot be read: ENCRYPTION_KEY (or COOKIE_SECRET) has changed. Enter it again');
  }
}
