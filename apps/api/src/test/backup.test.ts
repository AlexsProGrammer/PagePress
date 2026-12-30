// Backups: what a backup file holds, what a restore refuses, and that a restore brings back the same content.
// The restore replaces the database file, so it is the last test of this file.

import { APP_VERSION } from '../lib/version.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import { pipeline } from 'stream/promises';
import { extract, pack } from 'tar-stream';
import { createClient } from '@libsql/client';
import type { FastifyInstance } from 'fastify';
import { createTestApp, createUser } from './helpers.js';
import {
  BACKUP_FORMAT_VERSION, BACKUP_NAME, createBackup, currentBackupPaths, listBackups, 
  restoreBackup, verifyBackup, type BackupPaths,
} from '../lib/backup.js';

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** The entries of an archive, by name */
async function readEntries(file: string): Promise<Map<string, Buffer>> {
  const entries = new Map<string, Buffer>();
  const unpacker = extract();
  unpacker.on('entry', (header, stream, next) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: unknown) => {
      chunks.push(chunk as Buffer);
    });
    stream.on('end', () => {
      entries.set(header.name, Buffer.concat(chunks));
      next();
    });
    stream.on('error', next);
  });
  await pipeline(fs.createReadStream(file), unpacker);
  return entries;
}

/** Write an archive from entries. The archive is what a test wants it to be, correct or not */
async function writeEntries(file: string, entries: Map<string, Buffer>): Promise<void> {
  const archive = pack();
  const out = fs.createWriteStream(file);
  const done = pipeline(archive, out);
  for (const [name, bytes] of entries) {
    await new Promise<void>((resolve, reject) => {
      archive.entry({ name, size: bytes.length }, bytes, (error) => (error ? reject(error) : resolve()));
    });
  }
  archive.finalize();
  await done;
}

/** A manifest that matches the entries, so that a test can change one thing at a time */
function withManifest(entries: Map<string, Buffer>, overrides: Record<string, unknown> = {}): Map<string, Buffer> {
  const files = [...entries.entries()].filter(([name]) => name !== 'manifest.json').map(([name, bytes]) => ({
    path: name, size: bytes.length, sha256: sha256(bytes),
  }));
  const manifest = {
    format: 'pagepress-backup',
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: APP_VERSION,
    createdAt: new Date().toISOString(),
    files,
    ...overrides,
  };
  return new Map([...entries, ['manifest.json', Buffer.from(JSON.stringify(manifest))]]);
}

/** The usernames in a database file, read with a new connection so that the file on disk is what is checked */
async function usernamesIn(file: string): Promise<string[]> {
  const client = createClient({ url: `file:${file}` });
  try {
    const result = await client.execute('SELECT username FROM users ORDER BY username');
    return result.rows.map((row) => String(row.username));
  } finally {
    client.close();
  }
}

describe('backups', () => {
  let app: FastifyInstance;
  let paths: BackupPaths;
  const tmp = path.join(path.dirname(currentBackupPaths().databaseFile), 'backup-tests');

  beforeAll(async () => {
    app = await createTestApp();
    paths = currentBackupPaths();
    await fsp.mkdir(paths.uploadsDir, { recursive: true });
    await fsp.mkdir(paths.fontsDir, { recursive: true });
    await fsp.mkdir(tmp, { recursive: true });
    await fsp.writeFile(path.join(paths.uploadsDir, 'test-a.webp'), 'upload A');
    await fsp.writeFile(path.join(paths.fontsDir, 'test-font.woff2'), 'font bytes');
  });

  afterAll(async () => {
    await app.close();
  });

  it('writes one file with the database, the uploads, the fonts and a manifest with their checksums', async () => {
    const backup = await createBackup(paths);
    expect(backup.name).toMatch(BACKUP_NAME);

    const file = path.join(paths.backupsDir, backup.name);
    const entries = await readEntries(file);
    expect([...entries.keys()].sort()).toEqual(expect.arrayContaining([
      'manifest.json', 'database/pagepress.db', 'uploads/test-a.webp', 'fonts/test-font.woff2',
    ]));

    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8'));
    expect(manifest.format).toBe('pagepress-backup');
    expect(manifest.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    expect(manifest.appVersion).toBe(APP_VERSION);
    expect(manifest.files).toContainEqual({ path: 'uploads/test-a.webp', size: 8, sha256: sha256(Buffer.from('upload A')) });
    expect(manifest.files).toContainEqual(expect.objectContaining({ path: 'database/pagepress.db' }));

    expect(await verifyBackup(file, paths)).toEqual(expect.objectContaining({ files: expect.any(Array) }));
    expect((await listBackups(paths)).map((b) => b.name)).toContain(backup.name);
  });

  it('refuses an archive in which a file was changed after the checksum was made', async () => {
    const backup = await createBackup(paths);
    const entries = await readEntries(path.join(paths.backupsDir, backup.name));
    entries.set('uploads/test-a.webp', Buffer.from('changed!!!'));

    const tampered = path.join(tmp, 'tampered.tar');
    await writeEntries(tampered, entries);
    await expect(verifyBackup(tampered, paths)).rejects.toThrow(/checksum of uploads\/test-a\.webp does not match/);
  });

  it('refuses an archive with a file that the manifest does not list', async () => {
    const backup = await createBackup(paths);
    const entries = await readEntries(path.join(paths.backupsDir, backup.name));
    entries.set('uploads/extra.png', Buffer.from('not in the manifest'));

    // The manifest is the original one, so the extra file is not in it
    const file = path.join(tmp, 'extra.tar');
    await writeEntries(file, entries);
    await expect(verifyBackup(file, paths)).rejects.toThrow(/do not match its manifest/);
  });

  it('refuses an entry with a name that is not allowed, such as a path outside the folder', async () => {
    const entries = withManifest(new Map([['../escape.txt', Buffer.from('x')], ['database/pagepress.db', Buffer.from('x')]]));
    const file = path.join(tmp, 'escape.tar');
    await writeEntries(file, entries);
    await expect(verifyBackup(file, paths)).rejects.toThrow(/not allowed/);
  });

  it('refuses a backup made by a newer version of PagePress', async () => {
    const backup = await createBackup(paths);
    const entries = await readEntries(path.join(paths.backupsDir, backup.name));
    const file = path.join(tmp, 'newer.tar');
    await writeEntries(file, withManifest(entries, { appVersion: '99.0.0' }));
    await expect(verifyBackup(file, paths)).rejects.toThrow(/Update PagePress to 99\.0\.0/);
  });

  it('refuses a backup in another format version', async () => {
    const backup = await createBackup(paths);
    const entries = await readEntries(path.join(paths.backupsDir, backup.name));
    const file = path.join(tmp, 'format.tar');
    await writeEntries(file, withManifest(entries, { formatVersion: 2 }));
    await expect(verifyBackup(file, paths)).rejects.toThrow(/format 2/);
  });

  it('refuses a database that is damaged, even when the checksums match', async () => {
    const backup = await createBackup(paths);
    const entries = await readEntries(path.join(paths.backupsDir, backup.name));
    entries.set('database/pagepress.db', Buffer.from('this is not a database'));

    const file = path.join(tmp, 'damaged-db.tar');
    await writeEntries(file, withManifest(entries));
    await expect(verifyBackup(file, paths)).rejects.toThrow(/damaged|cannot be opened/);
  });

  it('makes no backup when the backups folder cannot be created, so a reset would not start', async () => {
    const blocker = path.join(tmp, 'blocker');
    await fsp.writeFile(blocker, 'a file, not a folder');
    await expect(createBackup({ ...paths, backupsDir: path.join(blocker, 'backups') })).rejects.toThrow();
  });

  it('restores the database, the uploads and the fonts, and keeps the state it replaces', async () => {
    const keeper = await createUser('viewer');
    const backup = await createBackup(paths);
    const archive = path.join(paths.backupsDir, backup.name);

    // Change things after the backup: a user goes, an upload is added and another removed
    const later = await createUser('viewer');
    await fsp.writeFile(path.join(paths.uploadsDir, 'test-later.webp'), 'added later');
    await fsp.rm(path.join(paths.uploadsDir, 'test-a.webp'));

    const result = await restoreBackup(archive, paths);
    expect(result.safetyBackup).toMatch(BACKUP_NAME);
    expect(result.files).toBe(3);

    // The database on disk is the one from the backup
    const names = await usernamesIn(paths.databaseFile);
    expect(names).toContain(keeper.username);
    expect(names).not.toContain(later.username);

    expect(await fsp.readFile(path.join(paths.uploadsDir, 'test-a.webp'), 'utf8')).toBe('upload A');
    expect(fs.existsSync(path.join(paths.uploadsDir, 'test-later.webp'))).toBe(false);
    expect(await fsp.readFile(path.join(paths.fontsDir, 'test-font.woff2'), 'utf8')).toBe('font bytes');

    // What the restore replaced is kept, so that it can be restored again
    const safetyEntries = await readEntries(path.join(paths.backupsDir, result.safetyBackup!));
    const safetyDb = path.join(tmp, 'safety.db');
    await fsp.writeFile(safetyDb, safetyEntries.get('database/pagepress.db')!);
    await expect(usernamesIn(safetyDb)).resolves.toContain(later.username);
  });
});
