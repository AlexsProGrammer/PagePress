// Reading an uploaded site file. It is foreign input: only the two kinds of names, with limits

import { Readable } from 'stream';
import { extract } from 'tar-stream';
import { siteFileSchema, type SiteFile } from '@pagepress/types';
import { badRequest, formatZodError } from '../errors.js';
import { z } from 'zod';

export const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
const MAX_JSON_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 5000;
const NAME = /^(site\.json|media\/[A-Za-z0-9_-]{1,100}\.[a-z0-9]{2,5})$/;

export interface SiteArchive {
  site: SiteFile;
  /** By file name */
  files: Map<string, Buffer>;
}

export async function readArchive(data: Buffer): Promise<SiteArchive> {
  const tar = extract();
  const files = new Map<string, Buffer>();
  let json: Buffer | null = null;
  let count = 0;
  let total = 0;
  const done = new Promise<void>((resolve, reject) => {
    tar.on('entry', (header, stream, next) => {
      const chunks: Buffer[] = [];
      total += header.size ?? 0;
      if (header.type !== 'file' || !NAME.test(header.name) || ++count > MAX_FILES || total > MAX_ARCHIVE_BYTES
        || (header.name === 'site.json' && (header.size ?? 0) > MAX_JSON_BYTES)) {
        reject(badRequest('This is not a site file, or it is too large'));
        return;
      }
      stream.on('data', (chunk) => chunks.push(chunk as Buffer));
      stream.on('end', () => {
        if (header.name === 'site.json') json = Buffer.concat(chunks);
        else files.set(header.name.slice('media/'.length), Buffer.concat(chunks));
        next();
      });
    });
    tar.on('finish', resolve);
    tar.on('error', () => reject(badRequest('This is not a site file')));
  });
  Readable.from(data).pipe(tar);
  await done;
  if (!json) throw badRequest('This is not a site file: site.json is missing');
  let parsed: unknown;
  try {
    parsed = JSON.parse((json as Buffer).toString('utf8'));
  } catch {
    throw badRequest('site.json cannot be read');
  }
  try {
    return { site: siteFileSchema.parse(parsed), files };
  } catch (error) {
    if (error instanceof z.ZodError) throw badRequest(`site.json is not valid: ${formatZodError(error)}`);
    throw error;
  }
}
