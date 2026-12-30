// PagePress v0.0.28 - 2026-12-30
// The session cookie. A browser only removes it if the options match those it was set with

import type { FastifyReply } from 'fastify';
import { env } from './env.js';

export const SESSION_COOKIE_NAME = 'pagepress_session';

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, { ...cookieOptions(), expires: expiresAt });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE_NAME, cookieOptions());
}
