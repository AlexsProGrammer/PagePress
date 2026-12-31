// Unpacks a plugin archive into an empty folder: a ZIP upload or an npm tarball. The archive is not
// trusted: no path may leave the folder, no links, and the number and size of files are limited

import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { createGunzip } from 'zlib';
import { extract } from 'tar-stream';
import yauzl from 'yauzl';
import { badRequest } from '../errors.js';

export const ARCHIVE_LIMITS = { files: 2000, bytes: 50 * 1024 * 1024, upload: 20 * 1024 * 1024 };

/** The parts of an entry name, or an error for a name that could leave the folder */
export function safeEntryPath(name: string): string[] {
  const parts = name.split('/').filter((part) => part !== '' && part !== '.');
  if (name.startsWith('/') || /[\\\0]/.test(name) || /^[a-zA-Z]:/.test(name) || parts.includes('..')) {
    throw badRequest(`The archive has a path that is not allowed: ${name}`);
  }
  return parts;
}

/** Counts files and unpacked bytes over one archive, and writes the files */
function writer(folder: string, limits: typeof ARCHIVE_LIMITS) {
  let files = 0;
  let bytes = 0;
  return async (parts: string[], content: AsyncIterable<unknown>): Promise<void> => {
    if (++files > limits.files) throw badRequest(`The archive has more than ${limits.files} files`);
    const target = path.join(folder, ...parts);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        done(bytes > limits.bytes ? badRequest(`The archive unpacks to more than ${limits.bytes / 1024 / 1024} MB`) : null, chunk);
      },
    });
    // `wx`: an entry can never overwrite one before it
    await pipeline(content, counter, fs.createWriteStream(target, { flags: 'wx' }));
  };
}

const UNIX_FILE_TYPE = 0o170000;
const UNIX_REGULAR = 0o100000;

export async function unzip(archive: Buffer, folder: string, limits = ARCHIVE_LIMITS): Promise<void> {
  const write = writer(folder, limits);
  await new Promise<void>((resolve, reject) => {
    const fail = (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      // yauzl refuses bad paths on its own
      reject(error instanceof Error && 'statusCode' in error ? error : badRequest(`This ZIP file cannot be used: ${message}`));
    };
    yauzl.fromBuffer(archive, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return fail(error);
      zip.on('error', fail);
      zip.on('end', () => resolve());
      zip.on('entry', (entry: yauzl.Entry) => {
        try {
          const parts = safeEntryPath(entry.fileName);
          const type = (entry.externalFileAttributes >>> 16) & UNIX_FILE_TYPE;
          if (entry.fileName.endsWith('/')) return zip.readEntry();
          if (type !== 0 && type !== UNIX_REGULAR) throw badRequest(`The archive has a link or special file: ${entry.fileName}`);
          zip.openReadStream(entry, (openError, stream) => {
            if (openError || !stream) return fail(openError);
            write(parts, stream).then(() => zip.readEntry(), fail);
          });
        } catch (entryError) {
          fail(entryError);
        }
      });
      zip.readEntry();
    });
  });
}

export async function untargz(archive: Buffer, folder: string, limits = ARCHIVE_LIMITS): Promise<void> {
  const write = writer(folder, limits);
  const unpacker = extract();
  unpacker.on('entry', (header, stream, next) => {
    const run = async () => {
      if (header.type === 'directory') return void stream.resume();
      if (header.type !== 'file') throw badRequest(`The archive has a link or special file: ${header.name}`);
      await write(safeEntryPath(header.name), stream);
    };
    run().then(() => next(), (error: Error) => next(error));
  });
  try {
    await pipeline(Readable.from([archive]), createGunzip(), unpacker);
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error) throw error;
    throw badRequest(`This package cannot be unpacked: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The folder with plugin.json: the archive itself, or its only folder (as `package/` of npm) */
export async function pluginRoot(folder: string): Promise<string> {
  if (fs.existsSync(path.join(folder, 'plugin.json'))) return folder;
  const entries = await fsp.readdir(folder, { withFileTypes: true });
  if (entries.length === 1 && entries[0]!.isDirectory()) return path.join(folder, entries[0]!.name);
  return folder;
}
