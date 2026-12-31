// Files of the library that only some may see, such as /pp-files/<uuid>.pdf. Each request is checked

import type { FastifyInstance } from 'fastify';
import { createReadStream } from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { like } from 'drizzle-orm';
import { z } from 'zod';
import { db, getPrivateUploadsDir } from '../lib/db.js';
import { media } from '../lib/schema.js';
import { allows, staffMay } from '../lib/access.js';
import { memberOf } from '../lib/members.js';
import { viewerOf } from '../lib/viewer.js';
import { notFound } from '../lib/errors.js';

/** The names the library gives: a UUID, maybe the width of a version, and the extension */
const NAME = /^([0-9a-f-]{36})(?:-w\d+)?\.[a-z0-9]{1,8}$/;

export async function privateFileRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/:filename', async (request, reply) => {
    const { filename } = z.strictObject({ filename: z.string().max(100) }).parse(request.params);
    const match = NAME.exec(filename);
    const rows = match ? await db.select().from(media).where(like(media.filename, `${match[1]}.%`)) : [];
    const row = rows.find((one) => one.filename === filename || one.variants.some((variant) => variant.filename === filename));
    const allowed = !!row?.access && (staffMay({ permissions: (await viewerOf(request))?.permissions }, 'media.read')
      || allows(row.access, { member: await memberOf(request) }));
    // A file that may not be seen does not exist
    if (!row || !allowed) throw notFound('File not found');

    const file = path.join(getPrivateUploadsDir(), filename);
    await fs.access(file).catch(() => { throw notFound('File not found'); });
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Security-Policy', row.mimeType === 'application/pdf' ? "default-src 'none'; frame-ancestors 'self'" : 'sandbox')
      .type(filename === row.filename ? row.mimeType : 'image/webp')
      .send(createReadStream(file));
  });
}
