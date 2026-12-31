// PagePress v0.0.38 - 2026-12-30
// Security headers on every answer: the admin and its API get the strict policy, the public site the relaxed one

import type { FastifyInstance } from 'fastify';
import { adminContentSecurityPolicy, publicContentSecurityPolicy } from '@pagepress/types';

const ADMIN_PATH = '/pp-admin';

const isAdminAddress = (url: string): boolean => {
  const path = url.split('?')[0] ?? '';
  return path === ADMIN_PATH || path.startsWith(`${ADMIN_PATH}/`);
};

/** The Content-Security-Policy for an address. Anything under /pp-admin, the admin and its API, is strict */
export function contentSecurityPolicyFor(url: string): string {
  return isAdminAddress(url) ? adminContentSecurityPolicy() : publicContentSecurityPolicy();
}

/** Strict transport security only when the visitor came over HTTPS. Browsers ignore it on plain HTTP anyway, but it must not be sent there */
export const HSTS_VALUE = 'max-age=31536000';

export function registerSecurityHeaders(server: FastifyInstance): void {
  server.addHook('onSend', async (request, reply, payload) => {
    // Some answers set their own policy, such as uploaded SVG files, which must keep their sandbox
    if (!reply.hasHeader('Content-Security-Policy')) {
      reply.header('Content-Security-Policy', contentSecurityPolicyFor(request.url));
    }
    // Other sites learn nothing either way. With helmet's `no-referrer` a browser sends `Origin: null` with a
    // form, which could not be told from a form on another site
    if (!isAdminAddress(request.url)) reply.header('Referrer-Policy', 'same-origin');
    if (request.protocol === 'https') {
      reply.header('Strict-Transport-Security', HSTS_VALUE);
    }
    return payload;
  });
}
