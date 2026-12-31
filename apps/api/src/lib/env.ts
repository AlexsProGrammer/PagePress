// PagePress v0.0.38 - 2026-12-30

import { randomBytes } from 'crypto';
import { z } from 'zod';
import dotenv from 'dotenv';
import { parseTrustProxy } from './trust-proxy.js';

// Load environment variables from .env file
dotenv.config();

/** `KEY=` in a .env file or an unset variable in Docker means "not set" */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema);

const SECRET_HELP = 'Create one with: openssl rand -hex 32';

/**
 * Environment variables schema
 */
const envSchema = z.object({
  DATABASE_URL: z.string().default('./data/pagepress.db'),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  COOKIE_SECRET: optional(z.string().min(16, `COOKIE_SECRET is too short. ${SECRET_HELP}`).optional()),
  /** How long a session lasts without being used */
  SESSION_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86400), // 24h
  /** Failed logins before the delays start */
  MAX_FAILED_LOGINS: z.coerce.number().int().positive().default(5),
  /** Longest delay between two login attempts */
  LOCKOUT_DURATION_SECONDS: z.coerce.number().int().positive().default(900), // 15min
  /** Which proxies may set the visitor's address. See trust-proxy.ts */
  TRUST_PROXY: z.string().default('false').transform((value, context) => {
    try {
      return parseTrustProxy(value);
    } catch (error) {
      context.addIssue({ code: 'custom', message: (error as Error).message });
      return false;
    }
  }),
  /** Other sites that may call the API from a browser, e.g. https://shop.example.com. Empty means none */
  CORS_ORIGINS: z.string().default('').transform((value, context) => {
    const origins = value.split(',').map((origin) => origin.trim()).filter(Boolean);
    for (const origin of origins) {
      let normalized: string | undefined;
      try {
        normalized = new URL(origin).origin;
      } catch {
        normalized = undefined;
      }
      if (normalized !== origin) {
        context.addIssue({ code: 'custom', message: `CORS_ORIGINS "${origin}" must be an origin like https://shop.example.com, without a path` });
      }
    }
    return origins;
  }),
  COOKIE_DOMAIN: z.string().optional(),
  /** Days an activity log entry is kept. Older entries are deleted once a day */
  ACTIVITY_LOG_DAYS: z.coerce.number().int().positive().default(180),
  /** For automated installs. Without it, a random one is printed in the log */
  SETUP_TOKEN: optional(z.string().min(8).optional()),
  /** Forbids installing and updating plugins in the browser, for example on the site of a client */
  PLUGINS_LOCKED: z.string().default('false').transform((value) => value === 'true' || value === '1'),
  /** Start without plugins and custom scripts, to repair a site */
  PAGEPRESS_SAFE_MODE: z.string().default('false').transform((value) => value === 'true' || value === '1'),
  /** Lets super admins run their own server code as scripts. Off by default */
  ALLOW_SERVER_SCRIPTS: z.string().default('false').transform((value) => value === 'true' || value === '1'),
  /** Encrypts stored secrets, such as the SMTP password. Without it, COOKIE_SECRET is used */
  ENCRYPTION_KEY: optional(z.string().min(16, `ENCRYPTION_KEY is too short. ${SECRET_HELP}`).optional()),
  /** The address that links in emails start with. Wins over the Site URL setting */
  PUBLIC_URL: optional(z.url({ protocol: /^https?$/ }).optional()),
  /** `capture` stores emails and shows them in the admin instead of sending them. Default outside production */
  EMAIL_DELIVERY: optional(z.enum(['smtp', 'capture']).optional()),
  /** Where plugins are installed from by name */
  PLUGIN_REGISTRY: optional(z.url().default('https://registry.npmjs.org')),
}).transform((values, context) => {
  if (values.NODE_ENV === 'production' && !values.COOKIE_SECRET) {
    context.addIssue({ code: 'custom', message: `COOKIE_SECRET is not set. ${SECRET_HELP}` });
  }
  // Elsewhere a secret that changes with every start is good enough
  const cookieSecret = values.COOKIE_SECRET ?? randomBytes(32).toString('hex');
  return {
    ...values,
    COOKIE_SECRET: cookieSecret,
    ENCRYPTION_KEY: values.ENCRYPTION_KEY ?? cookieSecret,
    EMAIL_DELIVERY: values.EMAIL_DELIVERY ?? (values.NODE_ENV === 'production' ? 'smtp' as const : 'capture' as const),
  };
});

/**
 * Parsed environment type
 */
export type Env = z.infer<typeof envSchema>;

/**
 * Validate and parse environment variables
 */
function validateEnv(): Env {
  const result = envSchema.safeParse(process.env);
  
  if (!result.success) {
    console.error('❌ Invalid environment variables:');
    for (const issue of result.error.issues) {
      console.error(`  ${issue.path.join('.') || 'environment'}: ${issue.message}`);
    }
    process.exit(1);
  }
  
  return result.data;
}

/**
 * Validated environment variables
 */
export const env: Env = validateEnv();
