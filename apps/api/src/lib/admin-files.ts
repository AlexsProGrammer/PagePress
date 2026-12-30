// PagePress v0.0.40 - 2026-12-31
// Serves the built admin under /pp-admin/. In development there is no build, and Vite serves the admin

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

/** apps/admin/dist, three folders up from src/lib and from dist/lib */
const ADMIN_DIR = fileURLToPath(new URL('../../../admin/dist', import.meta.url));

export async function registerAdminFiles(server: FastifyInstance, directory: string = ADMIN_DIR): Promise<void> {
  const indexFile = path.join(directory, 'index.html');
  if (!existsSync(indexFile)) return;
  const indexHtml = readFileSync(indexFile, 'utf8');
  const assetsDir = path.join(directory, 'assets') + path.sep;

  await server.register(fastifyStatic, {
    root: directory,
    prefix: '/pp-admin/',
    decorateReply: false,
    cacheControl: false,
    index: false,
    setHeaders: (response, filePath) => {
      // The names in assets/ contain a hash of the content, so they never change
      response.header('Cache-Control', filePath.startsWith(assetsDir) ? 'public, max-age=31536000, immutable' : 'no-cache');
      response.header('X-Content-Type-Options', 'nosniff');
    },
  });

  const sendIndex = (_request: FastifyRequest, reply: FastifyReply) =>
    reply.header('Cache-Control', 'no-cache').type('text/html').send(indexHtml);

  server.get('/pp-admin', (_request, reply) => reply.redirect('/pp-admin/', 301));
  server.get('/pp-admin/', sendIndex);
  server.decorate('adminIndex', sendIndex);
}

/** An address of a screen inside the admin, such as /pp-admin/pages. Files and the API are not */
export function isAdminScreen(request: FastifyRequest): boolean {
  const pathname = request.url.split('?')[0] ?? '';
  return (request.method === 'GET' || request.method === 'HEAD')
    && pathname.startsWith('/pp-admin/')
    && !/^\/pp-admin\/(api|assets)(\/|$)/.test(pathname)
    && path.extname(pathname) === '';
}

declare module 'fastify' {
  interface FastifyInstance {
    adminIndex?: (request: FastifyRequest, reply: FastifyReply) => FastifyReply;
  }
}
