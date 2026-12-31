// The browser files of running plugins. The script is for logged-in users. The stylesheet is public,
// because public pages link it

import type { FastifyInstance } from 'fastify';
import * as fsp from 'fs/promises';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { ASSETS, assetPath, type AssetName } from '../lib/plugins/admin-assets.js';
import { requireAuth } from '../middleware/auth.js';

const params = z.object({ id: z.string() });

export async function pluginAssetRoutes(fastify: FastifyInstance): Promise<void> {
  const serve = (name: AssetName, preHandler: Array<typeof requireAuth>) => {
    fastify.get(`/:id/${name}`, { preHandler }, async (request, reply) => {
      const file = assetPath(params.parse(request.params).id, name);
      if (!file) throw notFound('Not found');
      return reply.type(ASSETS[name]).header('Cache-Control', 'no-cache').header('X-Content-Type-Options', 'nosniff')
        .send(await fsp.readFile(file));
    });
  };
  serve('admin.js', [requireAuth]);
  serve('client.css', []);
}
