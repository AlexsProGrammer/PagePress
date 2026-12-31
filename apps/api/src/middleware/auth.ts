// PagePress v0.0.28 - 2026-12-30
// Authentication middleware for protected routes

import { CONTENT_PERMISSION, type ContentAction } from '@pagepress/types';
import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { Permission } from '@pagepress/types';
import { getSessionUser, renewSession, type SessionUser } from '../lib/auth.js';
import { SESSION_COOKIE_NAME, setSessionCookie, clearSessionCookie } from '../lib/session-cookie.js';
import { assertPermissions } from '../lib/permissions.js';
import { forbidden } from '../lib/errors.js';

export { SESSION_COOKIE_NAME };

/**
 * Extend FastifyRequest to include user data and session ID
 */
declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser;
    sessionId?: string;
  }
}

/**
 * Authentication middleware that requires a valid session.
 * Extends a session that is half over, and attaches SafeUser to the request.
 */
export const requireAuth: preHandlerHookHandler = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  const token = request.cookies[SESSION_COOKIE_NAME];

  if (!token) {
    return reply.status(401).send({
      success: false,
      error: 'Authentication required',
    });
  }

  const found = await getSessionUser(token);

  if (!found) {
    // Clear invalid/expired session cookie
    clearSessionCookie(reply);
    return reply.status(401).send({
      success: false,
      error: 'Session expired or invalid',
    });
  }

  // The browser drops the cookie at the old time unless it is sent again
  const expiresAt = await renewSession(found.session);
  if (expiresAt) setSessionCookie(reply, token, expiresAt);

  // Attach safe user data (never password hash) to request
  request.user = found.user;
  request.sessionId = found.session.id;
};

/**
 * A preHandler that protects a route. `required` lets the route test see that it is protected.
 */
export type PermissionGuard = preHandlerHookHandler & { required: readonly string[] };

/**
 * Require all of the given permissions. Must be used after requireAuth.
 */
export function requirePermission(...names: [Permission, ...Permission[]]): PermissionGuard {
  const guard: preHandlerHookHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.status(401).send({
        success: false,
        error: 'Authentication required',
      });
    }
    assertPermissions(request.user, ...names);
  };
  return Object.assign(guard, { required: names });
}

/**
 * Require at least one of the permissions, for routes that serve several kinds of thing.
 * The route checks the one that fits afterwards. Must be used after requireAuth.
 */
export function requireAnyPermission(...names: [Permission, ...Permission[]]): PermissionGuard {
  const guard: preHandlerHookHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.status(401).send({
        success: false,
        error: 'Authentication required',
      });
    }
    if (!names.some((name) => request.user!.permissions.includes(name))) {
      throw forbidden(`Missing permission: ${names.join(' or ')}`);
    }
  };
  return Object.assign(guard, { required: names });
}

/**
 * Require the action on at least one content type, or one of `also`. Which type it is, the route
 * checks once it knows the entry
 */
export function requireContent(action: ContentAction | ContentAction[], ...also: Permission[]): PermissionGuard {
  const actions = [action].flat();
  const names = [...actions.map((one) => `content.*.${one}`), ...also];
  const guard: preHandlerHookHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.user) {
      return reply.status(401).send({
        success: false,
        error: 'Authentication required',
      });
    }
    const allowed = request.user.permissions.some((name) => also.includes(name)
      || (CONTENT_PERMISSION.test(name) && actions.some((one) => name.endsWith(`.${one}`))));
    if (!allowed) throw forbidden(`Missing permission: ${names.join(' or ')}`);
  };
  return Object.assign(guard, { required: names });
}

const superAdminGuard: preHandlerHookHandler = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  if (!request.user) {
    return reply.status(401).send({
      success: false,
      error: 'Authentication required',
    });
  }

  if (request.user.role !== 'super_admin') {
    return reply.status(403).send({
      success: false,
      error: 'Super admin access required',
    });
  }
};

/**
 * Authentication middleware that requires super admin role
 * Must be used after requireAuth
 */
export const requireSuperAdmin: PermissionGuard = Object.assign(superAdminGuard, {
  required: ['super_admin'],
});
