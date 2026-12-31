// Fetches a plugin from an npm registry. npm is not run, so no install scripts run, and packages the
// plugin depends on are not installed: a plugin ships bundled

import { createHash } from 'crypto';
import { z } from 'zod';
import { env } from '../env.js';
import { badRequest } from '../errors.js';
import { ARCHIVE_LIMITS } from './archive.js';

export const PACKAGE_NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

const metadataSchema = z.object({
  'dist-tags': z.record(z.string(), z.string()),
  versions: z.record(z.string(), z.object({
    dist: z.object({ tarball: z.url(), integrity: z.string().startsWith('sha512-') }),
  })),
});

async function download(url: string, limit: number): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!response?.ok || !response.body) throw badRequest(response?.status === 404 ? 'This package does not exist' : 'The package registry could not be reached');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > limit) throw badRequest('This package is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The tarball of a package, checked against the checksum of the registry */
export async function fetchPackage(name: string, version?: string): Promise<Buffer> {
  if (!PACKAGE_NAME.test(name)) throw badRequest('This is not a package name');
  const registry = env.PLUGIN_REGISTRY.replace(/\/$/, '');
  const raw = await download(`${registry}/${name.replace('/', '%2f')}`, 20 * 1024 * 1024);
  const parsed = metadataSchema.safeParse(JSON.parse(raw.toString('utf8')));
  if (!parsed.success) throw badRequest('The registry sent an answer that cannot be read');

  const wanted = version ?? parsed.data['dist-tags'].latest;
  const found = wanted ? parsed.data.versions[wanted] : undefined;
  if (!found) throw badRequest(`Version ${wanted ?? ''} of this package does not exist`);
  if (new URL(found.dist.tarball).origin !== new URL(registry).origin) throw badRequest('The registry points to another server');

  const tarball = await download(found.dist.tarball, ARCHIVE_LIMITS.upload);
  if (`sha512-${createHash('sha512').update(tarball).digest('base64')}` !== found.dist.integrity) {
    throw badRequest('The downloaded package does not match its checksum');
  }
  return tarball;
}
