// PagePress v0.0.38 - 2026-12-30
// Security headers on every answer: the admin and its API get the strict policy, the public site the relaxed one

import type { FastifyInstance } from 'fastify';
import { adminContentSecurityPolicy, publicContentSecurityPolicy } from '@pagepress/types';

const ADMIN_PATH = '/pp-admin';

/** The Content-Security-Policy for an address. Anything under /pp-admin, the admin and its API, is strict */
export function contentSecurityPolicyFor(url: string): string {
  const path = url.split('?')[0] ?? '';
  const isAdmin = path === ADMIN_PATH || path.startsWith(`${ADMIN_PATH}/`);
  return isAdmin ? adminContentSecurityPolicy() : publicContentSecurityPolicy();
}

/** Strict transport security only when the visitor came over HTTPS. Browsers ignore it on plain HTTP anyway, but it must not be sent there */
export const HSTS_VALUE = 'max-age=31536000';

export function registerSecurityHeaders(server: FastifyInstance): void {
  server.addHook('onSend', async (request, reply, payload) => {
    // Some answers set their own policy, such as uploaded SVG files, which must keep their sandbox
    if (!reply.hasHeader('Content-Security-Policy')) {
      reply.header('Content-Security-Policy', contentSecurityPolicyFor(request.url));
    }
    if (request.protocol === 'https') {
      reply.header('Strict-Transport-Security', HSTS_VALUE);
    }
    return payload;
  });
}
