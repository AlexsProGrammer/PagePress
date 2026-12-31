// Helpers for the plugin tests

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { crc32 } from 'zlib';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { TestSession } from './helpers.js';

export const FIXTURES = fileURLToPath(new URL('./plugins', import.meta.url));

/** The files of a fixture plugin, by path */
export function fixtureFiles(id: string, root = path.join(FIXTURES, id), prefix = ''): Record<string, string> {
  return Object.assign({}, ...fs.readdirSync(root, { withFileTypes: true }).map((entry) => {
    const file = path.join(root, entry.name);
    return entry.isDirectory()
      ? fixtureFiles(id, file, `${prefix}${entry.name}/`)
      : { [prefix + entry.name]: fs.readFileSync(file, 'utf8') };
  })) as Record<string, string>;
}

/** A ZIP without compression. `mode` is the Unix mode of an entry, to make links */
export function zipOf(files: Record<string, string>, modes: Record<string, number> = {}): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    // Made on Unix, so that the mode counts
    entry.writeUInt16LE((3 << 8) | 20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(((modes[name] ?? 0o100644) * 0x10000) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, fileName, data);
    central.push(entry, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** Upload a ZIP as the admin does */
export function uploadZip(app: FastifyInstance, session: TestSession, url: string, zip: Buffer): Promise<LightMyRequestResponse> {
  const boundary = 'pp-test-boundary';
  return app.inject({
    method: 'POST',
    url: `/pp-admin/api${url}`,
    cookies: session.cookies,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.zip"\r\nContent-Type: application/zip\r\n\r\n`),
      zip,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}
