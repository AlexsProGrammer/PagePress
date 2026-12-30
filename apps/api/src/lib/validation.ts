// PagePress v0.0.38 - 2026-12-30
// Schemas used by more than one route

import { z } from 'zod';

/** Stored and compared in lower case */
export const emailSchema = z.email().max(255).toLowerCase();

/**
 * Per route and IP address, for everything that lets somebody guess a secret.
 * The address is always the key here, so a visitor cannot get a new limit by changing the session cookie
 */
export const AUTH_RATE_LIMIT = {
  rateLimit: {
    max: 10,
    timeWindow: '1 minute',
    keyGenerator: (request: { ip: string }) => `address:${request.ip}`,
  },
};

/** A flag in the query string: `true` or `false`, nothing else. `?published=0` is refused, not read as true */
export const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');
