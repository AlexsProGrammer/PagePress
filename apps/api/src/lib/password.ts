// PagePress v0.0.14 - 2026-02-28
// Password hashing and validation utilities

import bcrypt from 'bcryptjs';
import { PASSWORD_RULES } from '@pagepress/types';

/**
 * Number of salt rounds for bcrypt
 * 12 is a good balance between security and performance
 */
const SALT_ROUNDS = 12;

/**
 * Password strength validation result
 */
export interface PasswordStrengthResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate password strength against the shared rules
 */
export function validatePasswordStrength(password: string): PasswordStrengthResult {
  const errors = PASSWORD_RULES.filter((rule) => !rule.test(password)).map((rule) => rule.error);
  return { valid: errors.length === 0, errors };
}

/**
 * Hash a plain text password
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(SALT_ROUNDS);
  return bcrypt.hash(password, salt);
}

/**
 * Verify a password against a hash
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
