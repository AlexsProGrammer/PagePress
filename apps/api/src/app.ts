// PagePress v0.0.41 - 2026-12-31
// Builds the Fastify app without opening a port or touching the database, so tests can use it

import Fastify, { type FastifyInstance, type FastifyRequest, type RouteOptions } from 'fastify';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { createHash } from 'crypto';
import * as path from 'path';
import { z } from 'zod';
import { env } from './lib/env.js';
import { getFontsDir, getUploadsDir } from './lib/db.js';
import { AppError, formatZodError } from './lib/errors.js';
import { LOG_REDACT_PATHS, maskSecrets } from './lib/log-redaction.js';
import { trashRoutes } from './routes/trash.js';
import { registerSecurityHeaders } from './lib/security-headers.js';
import { toFastifyTrustProxy } from './lib/trust-proxy.js';
import { SESSION_COOKIE_NAME } from './lib/session-cookie.js';
import { healthRoutes } from './routes/health.js';
import { codeRunnerRoutes } from './routes/code-runner.js';
import { authRoutes } from './routes/auth.js';
import { pagesRoutes } from './routes/pages.js';
import { pageVersionsRoutes } from './routes/page-versions.js';
import { entriesRoutes } from './routes/entries.js';
import { contentTypesRoutes } from './routes/content-types.js';
import { mediaRoutes } from './routes/media.js';
import { settingsRoutes } from './routes/settings.js';
import { themeRoutes } from './routes/theme.js';
import { fontRoutes } from './routes/fonts.js';
import { templatesRoutes } from './routes/templates.js';
import { sectionTemplatesRoutes } from './routes/section-templates.js';
import { styleClassesRoutes } from './routes/style-classes.js';
import { globalElementsRoutes } from './routes/global-elements.js';
import { dynamicDataRoutes } from './routes/dynamic-data.js';
import { publicRendererRoutes } from './routes/public.js';
import { HookAbort } from '@pagepress/plugin-sdk';
import { hooks } from './lib/hooks.js';
import { registerCoreHooks } from './lib/core-hooks.js';
import { defineCoreJobs } from './lib/maintenance.js';
import { emailRoutes } from './routes/email.js';
import { usersRoutes } from './routes/users.js';
import { rolesRoutes } from './routes/roles.js';
import { invitesRoutes } from './routes/invites.js';
import { activityLogsRoutes } from './routes/activity-logs.js';
import { backupsRoutes } from './routes/backups.js';
import { redirectsRoutes } from './routes/redirects.js';
import { menusRoutes } from './routes/menus.js';
import { translationsRoutes } from './routes/translations.js';
import { pluginsRoutes } from './routes/plugins.js';
import { pluginApiRoutes } from './routes/plugin-api.js';
import { pluginAssetRoutes } from './routes/plugin-assets.js';
import { searchRoutes } from './routes/search.js';
import { queryRoutes } from './routes/query.js';
import { scriptsRoutes } from './routes/scripts.js';
import { scriptErrorRoutes } from './routes/script-errors.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { sendNotFound } from './routes/public.js';
import { formsRoutes } from './routes/forms.js';
import { formSubmitRoutes } from './routes/form-submit.js';
import { startersRoutes } from './routes/starters.js';
import { membersRoutes } from './routes/members.js';
import { accessRoutes } from './routes/access.js';
import { accountRoutes } from './routes/account.js';
import { privateFileRoutes } from './routes/private-files.js';
import { apiKeysRoutes } from './routes/api-keys.js';
import { publicApiRoutes } from './routes/v1/index.js';
import { webhooksRoutes } from './routes/webhooks.js';
import { defineWebhookJobs, registerWebhookHooks } from './lib/webhooks.js';
import { transferRoutes } from './routes/transfer.js';
import { defineImportJob } from './lib/wordpress/import.js';
import { isAdminScreen, registerAdminFiles } from './lib/admin-files.js';

/**
 * Create a configured server. The database must be initialized before it handles requests.
 */
export async function buildApp(
  options: { onRoute?: (route: RouteOptions) => void; rateLimit?: boolean } = {},
): Promise<FastifyInstance> {
  const server = Fastify({
    logger: {
      level: env.NODE_ENV === 'development' ? 'debug' : env.NODE_ENV === 'test' ? 'silent' : 'info',
      transport: env.NODE_ENV === 'development'
        ? {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'HH:MM:ss Z',
              ignore: 'pid,hostname',
            },
          }
        : undefined,
      // Cookies, passwords and tokens never reach the log. Production writes JSON, as pino does by default
      redact: { paths: LOG_REDACT_PATHS, censor: '[redacted]' },
      serializers: {
        // Only what a request log needs. Headers are left out, and tokens in the address are hidden
        req(request) {
          return {
            method: request.method,
            url: maskSecrets(request.url),
            hostname: request.hostname,
            remoteAddress: request.ip,
          };
        },
      },
    },
    // See trust-proxy.ts. Behind a proxy, only the addresses named here may say where a visitor comes from
    trustProxy: toFastifyTrustProxy(env.TRUST_PROXY),
  });

  registerCoreHooks(hooks);
  defineCoreJobs();
  registerWebhookHooks(hooks);
  defineWebhookJobs();
  defineImportJob();
  if (options.onRoute) server.addHook('onRoute', options.onRoute);
  registerErrorHandlers(server);
  // Off in tests, which send many requests at once, unless a test asks for it
  const limitRequests = options.rateLimit ?? env.NODE_ENV !== 'test';
  await registerPlugins(server);
  await registerRoutes(server, limitRequests);

  return server;
}

/**
 * Register global error handlers
 */
function registerErrorHandlers(server: FastifyInstance): void {
  // Global error handler — consistent JSON error responses
  server.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, request, reply) => {
    // Zod validation errors
    if (error instanceof z.ZodError) {
      return reply.status(400).send({
        success: false,
        error: formatZodError(error),
        details: error.flatten().fieldErrors,
      });
    }

    // A guard stopped the action. Its reason is meant for the user
    if (error instanceof HookAbort) {
      return reply.status(422).send({ success: false, error: error.message });
    }

    // App-level errors
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        success: false,
        error: error.message,
        ...(error.details ? { details: error.details } : {}),
      });
    }

    if (error.statusCode === 413) {
      return reply.status(413).send({
        success: false,
        error: 'This request is too large. A page can be at most 10 MB.',
      });
    }

    // Rate limit errors
    if (error.statusCode === 429) {
      return reply.status(429).send({
        success: false,
        error: 'Too many requests. Please try again later.',
      });
    }

    // Fastify validation errors
    if (error.validation) {
      return reply.status(400).send({
        success: false,
        error: error.message,
      });
    }

    // Log unexpected errors (don't expose internals in production)
    request.log.error(error, 'Unhandled error');
    const message = env.NODE_ENV === 'development'
      ? error.message
      : 'Internal server error';

    return reply.status(error.statusCode ?? 500).send({
      success: false,
      error: message,
    });
  });

  // Not found handler — JSON for API routes, the site's own 404 page for everything else
  server.setNotFoundHandler((request, reply) => {
    // The admin routes in the browser, so a reload of one of its screens gets the admin again
    if (server.adminIndex && isAdminScreen(request)) return server.adminIndex(request, reply);
    return sendNotFound(request, reply);
  });
}

/**
 * Register plugins
 */
async function registerPlugins(server: FastifyInstance): Promise<void> {
  // Helmet - the other security headers. The policies come from registerSecurityHeaders, which
  // differ for the admin and the public site, and HSTS is only sent over HTTPS
  await server.register(helmet, {
    contentSecurityPolicy: false,
    strictTransportSecurity: false,
  });
  registerSecurityHeaders(server);

  // Compression for everything that is text: pages, scripts, styles, JSON, SVG. Brotli when the browser takes it
  await server.register(compress, {
    global: true,
    encodings: ['br', 'gzip'],
    threshold: 1024,
  });

  // Cookie support for sessions
  await server.register(cookie, {
    secret: env.COOKIE_SECRET,
    parseOptions: {},
  });

  // Multipart support for file uploads. The size limit of a file is a site setting (at most 100 MB),
  // checked while the file is received in routes/media.ts
  await server.register(multipart, {
    limits: {
      fileSize: 100 * 1024 * 1024,
      files: 1,
    },
  });

  // Static file serving for uploads. A replaced file keeps its address, so the browser must ask again
  // (the ETag makes that cheap, a 304 without the file). It is not cached for a year
  await server.register(fastifyStatic, {
    root: path.resolve(getUploadsDir()),
    prefix: '/uploads/',
    decorateReply: false,
    cacheControl: false,
    setHeaders: (response, filePath) => {
      response.header('Cache-Control', 'no-cache');
      response.header('X-Content-Type-Options', 'nosniff');
      // Also covers SVGs uploaded before they were sanitised
      if (filePath.toLowerCase().endsWith('.svg')) {
        response.header('Content-Security-Policy', 'sandbox');
      }
    },
  });

  // Font files of the theme. A file never changes under its name
  await server.register(fastifyStatic, {
    root: path.resolve(getFontsDir()),
    prefix: '/fonts/',
    decorateReply: false,
    maxAge: '1y',
    immutable: true,
    setHeaders: (response) => {
      response.header('X-Content-Type-Options', 'nosniff');
    },
  });

  // CORS. The admin and the public site share one origin, so only the sites named in CORS_ORIGINS get headers
  await server.register(cors, {
    origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : false,
    credentials: true,
  });
}

/** Per logged-in user, or per address for everybody else. A session cookie is hashed, so the limiter never holds it */
export function adminRateLimitKey(request: FastifyRequest): string {
  const token = request.cookies[SESSION_COOKIE_NAME];
  if (token) return `session:${createHash('sha256').update(token).digest('hex')}`;
  return `address:${request.ip}`;
}

/**
 * Register routes
 */
async function registerRoutes(server: FastifyInstance, limitRequests: boolean): Promise<void> {
  // Admin API routes — all behind /pp-admin/api prefix
  await server.register(async function adminApiRoutes(adminApi) {
    // Limits the admin API only. Pages, uploads and fonts are not limited, so a busy site is never blocked.
    // Login, register and the invite check have a stricter limit of their own (AUTH_RATE_LIMIT)
    if (limitRequests) {
      await adminApi.register(rateLimit, {
        global: true,
        max: 600,
        timeWindow: '1 minute',
        keyGenerator: adminRateLimitKey,
      });
    }

    await adminApi.register(healthRoutes);
    await adminApi.register(codeRunnerRoutes);
    await adminApi.register(authRoutes, { prefix: '/auth' });
    await adminApi.register(pagesRoutes, { prefix: '/pages' });
    await adminApi.register(pageVersionsRoutes, { prefix: '/pages' });
    await adminApi.register(contentTypesRoutes, { prefix: '/content-types' });
    await adminApi.register(entriesRoutes, { prefix: '/entries' });
    await adminApi.register(pageVersionsRoutes, { prefix: '/entries', kind: 'entry' });
    await adminApi.register(mediaRoutes, { prefix: '/media' });
    await adminApi.register(settingsRoutes, { prefix: '/settings' });
    await adminApi.register(themeRoutes, { prefix: '/theme' });
    await adminApi.register(fontRoutes, { prefix: '/theme/fonts' });
    await adminApi.register(templatesRoutes, { prefix: '/templates' });
    await adminApi.register(sectionTemplatesRoutes, { prefix: '/section-templates' });
    await adminApi.register(styleClassesRoutes, { prefix: '/style-classes' });
    await adminApi.register(globalElementsRoutes, { prefix: '/global-elements' });
    await adminApi.register(pageVersionsRoutes, { prefix: '/global-elements', kind: 'global' });
    await adminApi.register(dynamicDataRoutes, { prefix: '/dynamic-data' });
    await adminApi.register(usersRoutes, { prefix: '/users' });
    await adminApi.register(rolesRoutes, { prefix: '/roles' });
    await adminApi.register(invitesRoutes, { prefix: '/invites' });
    await adminApi.register(activityLogsRoutes, { prefix: '/activity-logs' });
    await adminApi.register(backupsRoutes, { prefix: '/backups' });
    await adminApi.register(redirectsRoutes, { prefix: '/redirects' });
    await adminApi.register(menusRoutes, { prefix: '/menus' });
    await adminApi.register(translationsRoutes, { prefix: '/translations' });
    await adminApi.register(formsRoutes, { prefix: '/forms' });
    await adminApi.register(scriptsRoutes, { prefix: '/scripts' });
    await adminApi.register(scriptErrorRoutes, { prefix: '/script-errors' });
    await adminApi.register(emailRoutes, { prefix: '/email' });
    await adminApi.register(searchRoutes, { prefix: '/search' });
    await adminApi.register(queryRoutes, { prefix: '/query' });
    await adminApi.register(dashboardRoutes, { prefix: '/dashboard' });
    await adminApi.register(startersRoutes, { prefix: '/starters' });
    await adminApi.register(membersRoutes, { prefix: '/members' });
    await adminApi.register(accessRoutes);
    await adminApi.register(apiKeysRoutes, { prefix: '/api-keys' });
    await adminApi.register(webhooksRoutes, { prefix: '/webhooks' });
    await adminApi.register(transferRoutes, { prefix: '/transfer' });
    await adminApi.register(trashRoutes, { prefix: '/trash' });
    await adminApi.register(pluginsRoutes, { prefix: '/plugins' });
    await adminApi.register(pluginApiRoutes, { prefix: '/x' });
    await adminApi.register(pluginAssetRoutes, { prefix: '/plugin-assets' });
  }, { prefix: '/pp-admin/api' });

  // Visitors send forms here. Its own limit, per address
  await server.register(formSubmitRoutes, { prefix: '/pp-forms', limitRequests });

  // Visitor accounts, and the files that only some may see
  await server.register(accountRoutes, { prefix: '/pp-account', limitRequests });
  await server.register(privateFileRoutes, { prefix: '/pp-files' });

  // For other programs, with API keys. It limits each key itself
  await server.register(publicApiRoutes, { prefix: '/api/v1' });

  await registerAdminFiles(server);

  // Public renderer — the homepage, and every other address through a catch-all (see routes/public.ts)
  await server.register(publicRendererRoutes);
}
