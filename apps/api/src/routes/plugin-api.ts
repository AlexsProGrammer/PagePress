// The routes of plugins, under /pp-admin/api/x/<id>/. One route of Fastify looks them up in the table
// of the loaded plugins, so that a plugin can be switched off without a restart

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { PluginRoute } from '@pagepress/plugin-sdk';
import { HookAbort } from '@pagepress/plugin-sdk';
import type { FastifyReply } from 'fastify';
import { audit } from '../lib/activity-log.js';
import { AppError, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { getLoaded, recordPluginError } from '../lib/plugins/runtime.js';
import { getSessionUser } from '../lib/auth.js';
import { csrfValid, memberOf } from '../lib/members.js';
import { requireAuth, SESSION_COOKIE_NAME, type PermissionGuard } from '../middleware/auth.js';

interface Match {
  pluginId: string;
  route: PluginRoute;
  params: Record<string, string>;
}

/** `/reviews/:reviewId` against `/reviews/42` */
export function matchPath(pattern: string, actual: string): Record<string, string> | null {
  const wanted = pattern.split('/').filter(Boolean);
  const given = actual.split('/').filter(Boolean);
  if (wanted.length !== given.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of wanted.entries()) {
    if (part.startsWith(':')) params[part.slice(1)] = given[index]!;
    else if (part !== given[index]) return null;
  }
  return params;
}

/** `external`: a call of the public API, which only finds the routes that are meant for it */
function find(request: FastifyRequest, external = false): Match {
  const { pluginId, '*': rest = '' } = request.params as { pluginId: string; '*'?: string };
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  // A fixed path wins over one with a parameter
  const routes = (getLoaded(pluginId)?.routes ?? []).filter((route) => !external || route.api).sort((a, b) => a.path.split(':').length - b.path.split(':').length);
  for (const route of routes) {
    const params = route.method === method ? matchPath(route.path, rest) : null;
    if (params) return { pluginId, route, params };
  }
  throw notFound('Route not found');
}

/** The permission of the route that was asked for. A public route needs no session */
const DEFAULT_BODY_LIMIT = 1024 * 1024;
const MAX_BODY_LIMIT = 10 * DEFAULT_BODY_LIMIT;

/** The routes of a plugin share one route of Fastify, so their limits are checked here, before the body is read */
async function limitBody(request: FastifyRequest): Promise<void> {
  const external = request.url.startsWith('/api/v1/');
  if (request.method === 'GET' || request.method === 'HEAD') return;
  let limit = DEFAULT_BODY_LIMIT;
  try {
    limit = Math.min(find(request, external).route.bodyLimit ?? DEFAULT_BODY_LIMIT, MAX_BODY_LIMIT);
  } catch { /* an unknown route keeps the default; the guard answers it */ }
  const length = request.headers['content-length'];
  if (length === undefined && request.headers['transfer-encoding']) throw new AppError(411, 'BAD_REQUEST', 'The length of the body is missing');
  if (Number(length ?? 0) > limit) throw new AppError(413, 'BAD_REQUEST', 'This request is too large');
}

const guard: PermissionGuard = Object.assign(async function (this: FastifyInstance, request: FastifyRequest, reply: Parameters<typeof requireAuth>[1]) {
  let match: Match;
  try {
    match = find(request);
  } catch (error) {
    // Which routes exist is not told to strangers
    if (!request.cookies[SESSION_COOKIE_NAME]) throw unauthorized();
    throw error;
  }
  if (match.route.public) {
    // The user is passed on when there is a session. A missing or old one is no reason to refuse
    const token = request.cookies[SESSION_COOKIE_NAME];
    request.user = token ? (await getSessionUser(token))?.user : undefined;
    return;
  }
  await (requireAuth as (r: FastifyRequest, p: typeof reply) => Promise<unknown>).call(this, request, reply);
  if (reply.sent) return;
  if (!(request.user!.permissions as readonly string[]).includes(match.route.permission!)) {
    throw forbidden(`Missing permission: ${match.route.permission}`);
  }
}, { required: ['the permission of the plugin route'] });

/** For the public API: the key stands for the user, so there is no session to look at */
const externalGuard = async (request: FastifyRequest) => {
  const { route } = find(request, true);
  if (!route.public && !(request.user!.permissions as readonly string[]).includes(route.permission!)) {
    throw forbidden(`Missing permission: ${route.permission}`);
  }
};

/** Cookies of a plugin start with its ID, so that no plugin reaches the session or another plugin */
const cookieName = (pluginId: string, name: string) => `pp_${pluginId}_${name}`;

/** A download, made with `request.file()` */
class FileAnswer {
  constructor(readonly content: Uint8Array, readonly name: string, readonly contentType: string) {}
}

function sendFile(reply: FastifyReply, file: FileAnswer) {
  const ascii = file.name.replace(/[^\x20-\x7e]|["\\]/g, '_') || 'download';
  return reply
    .header('Content-Type', /^[\w.+-]+\/[\w.+-]+$/.test(file.contentType) ? file.contentType : 'application/octet-stream')
    // Never shown in the page, whatever the file says it is
    .header('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Cache-Control', 'private, no-store')
    .send(Buffer.from(file.content));
}

function requestExtras(request: FastifyRequest, reply: FastifyReply, pluginId: string) {
  return {
    file: (content: Uint8Array, name: string, contentType: string) => new FileAnswer(content, name, contentType),
    can: (permission: string) => !!(request.user?.permissions as readonly string[] | undefined)?.includes(permission),
    header: (name: string) => {
      const value = request.headers[name.toLowerCase()];
      return Array.isArray(value) ? value[0] : value;
    },
    cookie: (name: string) => request.cookies[cookieName(pluginId, name)],
    setCookie: (name: string, value: string, maxAge: number) => {
      reply.setCookie(cookieName(pluginId, name), value, {
        httpOnly: true, sameSite: 'lax', secure: request.protocol === 'https', path: '/', maxAge,
      });
    },
  };
}

export async function pluginApiRoutes(fastify: FastifyInstance, { external = false }: { external?: boolean } = {}): Promise<void> {
  // Only in this scope: the text of a JSON body is kept for the routes that check a signature over it
  const parseJson = fastify.getDefaultJsonParser('error', 'error');
  fastify.removeContentTypeParser('application/json');
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    (request as FastifyRequest & { rawBody?: string }).rawBody = body as string;
    parseJson(request, body as string, done);
  });

  fastify.route({
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    url: '/:pluginId/*',
    preHandler: [external ? externalGuard : guard],
    bodyLimit: MAX_BODY_LIMIT,
    onRequest: [limitBody],
    handler: async (request, reply) => {
      const { pluginId, route, params } = find(request, external);
      const found = external ? null : await memberOf(request);
      // Cookies are sent by other sites too: a change needs the token of the session
      const member = found && (route.method === 'GET' || csrfValid(request, found)) ? { id: found.id, email: found.email, name: found.name } : null;
      let data: unknown;
      try {
        const body = route.body ? route.body.parse(request.body) : undefined;
        data = await route.handler({
          body, query: request.query, params, user: request.user ?? null, member, ip: request.ip,
          ...requestExtras(request, reply, pluginId),
          ...(route.rawBody && { rawBody: (request as FastifyRequest & { rawBody?: string }).rawBody ?? '' }),
        });
      } catch (error) {
        // A refusal is not a fault of the plugin
        if (error instanceof HookAbort) throw new AppError(422, 'PLUGIN', error.message);
        if (error instanceof z.ZodError || (error instanceof Error && error.name === 'ZodError')) {
          throw new AppError(400, 'BAD_REQUEST', 'Invalid input');
        }
        const status = (error as { statusCode?: unknown }).statusCode;
        if (typeof status === 'number' && status < 500) throw new AppError(status, 'PLUGIN', (error as Error).message);
        request.log.error(error, `Plugin "${pluginId}" failed`);
        await recordPluginError(pluginId, error);
        throw new AppError(500, 'PLUGIN_ERROR', `The plugin "${pluginId}" failed`);
      }
      if (route.method !== 'GET' && !(route.public && route.quiet)) await audit(request, `plugin.${pluginId}.write`, { type: 'plugin', id: pluginId, name: `${route.method} ${route.path}` });
      if (data instanceof FileAnswer) return sendFile(reply, data);
      return reply.send({ success: true, data: data ?? null });
    },
  });
}
