// PagePress v0.0.37 - 2026-12-30
// Builds the Fastify app without opening a port or touching the database, so tests can use it

import Fastify, { type FastifyInstance, type RouteOptions } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import * as path from 'path';
import { z } from 'zod';
import { env } from './lib/env.js';
import { getFontsDir, getUploadsDir } from './lib/db.js';
import { AppError, formatZodError } from './lib/errors.js';
import { healthRoutes } from './routes/health.js';
import { authRoutes } from './routes/auth.js';
import { pagesRoutes } from './routes/pages.js';
import { pageVersionsRoutes } from './routes/page-versions.js';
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
import { usersRoutes } from './routes/users.js';
import { rolesRoutes } from './routes/roles.js';
import { invitesRoutes } from './routes/invites.js';
import { activityLogsRoutes } from './routes/activity-logs.js';
import { backupsRoutes } from './routes/backups.js';
import { redirectsRoutes } from './routes/redirects.js';
import { sendNotFound } from './routes/public.js';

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
      serializers: {
        // Redact sensitive fields from logs
        req(request) {
          return {
            method: request.method,
            url: request.url,
            hostname: request.hostname,
            remoteAddress: request.ip,
          };
        },
      },
    },
    trustProxy: env.TRUST_PROXY,
  });

  if (options.onRoute) server.addHook('onRoute', options.onRoute);
  registerErrorHandlers(server);
  // Off in tests, which send many requests at once, unless a test asks for it
  await registerPlugins(server, options.rateLimit ?? env.NODE_ENV !== 'test');
  await registerRoutes(server);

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
  server.setNotFoundHandler((request, reply) => sendNotFound(request, reply));
}

/**
 * Register plugins
 */
async function registerPlugins(server: FastifyInstance, limitRequests: boolean): Promise<void> {
  // Helmet - Security headers
  await server.register(helmet, {
    contentSecurityPolicy: env.NODE_ENV === 'production',
  });

  // Rate limiting - Prevent abuse. Some routes set a stricter limit of their own
  if (limitRequests) {
    await server.register(rateLimit, {
      max: 100,
      timeWindow: '1 minute',
      keyGenerator: (request) => {
        return request.ip;
      },
    });
  }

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

  // Static file serving for uploads
  await server.register(fastifyStatic, {
    root: path.resolve(getUploadsDir()),
    prefix: '/uploads/',
    decorateReply: false,
    setHeaders: (response, filePath) => {
      response.setHeader('X-Content-Type-Options', 'nosniff');
      // Also covers SVGs uploaded before they were sanitised
      if (filePath.toLowerCase().endsWith('.svg')) {
        response.setHeader('Content-Security-Policy', 'sandbox');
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
      response.setHeader('X-Content-Type-Options', 'nosniff');
    },
  });

  // CORS - Allow frontend to connect
  await server.register(cors, {
    origin: env.NODE_ENV === 'development' ? true : ['http://localhost:5173'],
    credentials: true,
  });
}

/**
 * Register routes
 */
async function registerRoutes(server: FastifyInstance): Promise<void> {
  // Admin API routes — all behind /pp-admin/api prefix
  await server.register(async function adminApiRoutes(adminApi) {
    await adminApi.register(healthRoutes);
    await adminApi.register(authRoutes, { prefix: '/auth' });
    await adminApi.register(pagesRoutes, { prefix: '/pages' });
    await adminApi.register(pageVersionsRoutes, { prefix: '/pages' });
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
  }, { prefix: '/pp-admin/api' });

  // Public renderer — the homepage, and every other address through a catch-all (see routes/public.ts)
  await server.register(publicRendererRoutes);
}
