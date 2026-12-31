// PagePress v0.0.33 - 2026-12-30
// The logged-in user behind a public request, if there is one. Public pages use it for user data and conditions

import type { FastifyRequest } from 'fastify';
import { getSessionUser } from './auth.js';
import type { Viewer } from './render-context.js';
import { SESSION_COOKIE_NAME } from './session-cookie.js';

/** Reads the session cookie without renewing the session: a page view does not extend a login */
export async function viewerOf(request: FastifyRequest): Promise<Viewer | null> {
  const token = request.cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const found = await getSessionUser(token);
  if (!found) return null;

  const { username, email, role, permissions } = found.user;
  return { username, email, role, permissions };
}
