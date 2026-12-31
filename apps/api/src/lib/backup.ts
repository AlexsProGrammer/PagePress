// PagePress v0.0.37 - 2026-12-30
// Backups: one tar file with a copy of the database, the uploads and the fonts, and a manifest with the
// checksum of each file. A restore checks the whole archive before it replaces anything.
// Backups contain password hashes and personal data: the folder is never served by the web server

import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import { createClient } from '@libsql/client';
import { extract, pack } from 'tar-stream';
import { z } from 'zod';
import { AppError } from './errors.js';
import { env } from './env.js';
import { APP_VERSION } from './version.js';

export const BACKUP_FORMAT = 'pagepress-backup';
export const BACKUP_FORMAT_VERSION = 1;

const DATABASE_ENTRY = 'database/pagepress.db';
const MANIFEST_ENTRY = 'manifest.json';
/** Names an archive may contain. Anything else makes the archive invalid */
const ALLOWED_ENTRY = /^(database\/pagepress\.db|uploads\/[^/\\]+|fonts\/[^/\\]+|form-uploads\/[^/\\]+|private-uploads\/[^/\\]+)$/;
/** The name of a backup file as this app creates it */
export const BACKUP_NAME = /^pagepress-(auto-)?[0-9TZ-]+-[0-9a-f]{8}\.tar$/;
/** A backup made by the daily job. Only these are deleted again */
export const BACKUP_AUTO_NAME = /^pagepress-auto-[0-9TZ-]+-[0-9a-f]{8}\.tar$/;

/** Where the files of a database live. The same folders as lib/db.ts uses */
export interface BackupPaths {
  databaseFile: string;
  uploadsDir: string;
  fontsDir: string;
  formUploadsDir: string;
  privateUploadsDir: string;
  backupsDir: string;
}

/** The paths of the database this server runs with */
export function currentBackupPaths(): BackupPaths {
  return backupPathsFor(env.DATABASE_URL.replace('file:', ''));
}

export function backupPathsFor(databaseFile: string): BackupPaths {
  const file = path.resolve(databaseFile);
  const dataDir = path.dirname(file);
  return {
    databaseFile: file,
    uploadsDir: path.join(dataDir, 'uploads'),
    fontsDir: path.join(dataDir, 'fonts'),
    formUploadsDir: path.join(dataDir, 'form-uploads'),
    privateUploadsDir: path.join(dataDir, 'private-uploads'),
    backupsDir: path.join(dataDir, 'backups'),
  };
}

const manifestSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.number().int(),
  appVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  createdAt: z.iso.datetime(),
  files: z.array(z.strictObject({
    path: z.string().regex(ALLOWED_ENTRY),
    size: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })),
});

export type BackupManifest = z.infer<typeof manifestSchema>;

export interface BackupSummary {
  name: string;
  size: number;
  createdAt: Date;
}

export interface RestoreResult {
  /** The backup of the state that was replaced, made first. Null when there was no database */
  safetyBackup: string | null;
  files: number;
}

/** A backup or restore that was refused. The message says what to do */
export class BackupError extends AppError {
  constructor(message: string, statusCode = 400) {
    super(statusCode, 'BACKUP_ERROR', message);
  }
}

/** -1, 0 or 1, comparing two x.y.z versions */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

/** The regular files of a folder, by name. A missing folder has none */
export async function listFiles(dir: string): Promise<string[]> {
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** A consistent copy of the database, also while the server writes to it */
async function snapshotDatabase(databaseFile: string, target: string): Promise<void> {
  const client = createClient({ url: `file:${databaseFile}` });
  try {
    await client.execute('PRAGMA busy_timeout=5000');
    await client.execute({ sql: 'VACUUM INTO ?', args: [target] });
  } finally {
    client.close();
  }
}

/**
 * Create a backup file in the backups folder. The file appears under its final name only when it is complete.
 * Throws when any part fails, and then nothing is left behind.
 */
export async function createBackup(
  paths: BackupPaths, appVersion = APP_VERSION, { automatic = false }: { automatic?: boolean } = {},
): Promise<BackupSummary> {
  await fsp.mkdir(paths.backupsDir, { recursive: true, mode: 0o700 });

  const createdAt = new Date();
  const stamp = createdAt.toISOString().replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z');
  const name = `pagepress-${automatic ? 'auto-' : ''}${stamp}-${randomUUID().slice(0, 8)}.tar`;
  const file = path.join(paths.backupsDir, name);
  const partial = `${file}.partial`;
  const snapshot = path.join(paths.backupsDir, `.snapshot-${randomUUID()}.db`);

  try {
    await snapshotDatabase(paths.databaseFile, snapshot);

    const sources = [
      { entry: DATABASE_ENTRY, source: snapshot },
      ...(await listFiles(paths.uploadsDir)).map((f) => ({ entry: `uploads/${f}`, source: path.join(paths.uploadsDir, f) })),
      ...(await listFiles(paths.fontsDir)).map((f) => ({ entry: `fonts/${f}`, source: path.join(paths.fontsDir, f) })),
      ...(await listFiles(paths.formUploadsDir)).map((f) => ({ entry: `form-uploads/${f}`, source: path.join(paths.formUploadsDir, f) })),
      ...(await listFiles(paths.privateUploadsDir)).map((f) => ({ entry: `private-uploads/${f}`, source: path.join(paths.privateUploadsDir, f) })),
    ];

    const files = [];
    for (const { entry, source } of sources) {
      const stat = await fsp.stat(source);
      files.push({ path: entry, size: stat.size, sha256: await sha256Of(source), source });
    }

    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      appVersion,
      createdAt: createdAt.toISOString(),
      files: files.map(({ path: entry, size, sha256 }) => ({ path: entry, size, sha256 })),
    };

    const archive = pack();
    const out = fs.createWriteStream(partial, { mode: 0o600 });
    const written = pipeline(archive, out);
    // Errors are awaited below. This keeps a failure of an early step from being an unhandled rejection
    written.catch(() => undefined);

    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
    await new Promise<void>((resolve, reject) => {
      archive.entry({ name: MANIFEST_ENTRY, size: manifestBytes.length }, manifestBytes, (error) => (error ? reject(error) : resolve()));
    });
    for (const file of files) {
      await pipeline(fs.createReadStream(file.source), archive.entry({ name: file.path, size: file.size }));
    }
    archive.finalize();
    await written;

    await fsp.rename(partial, file);
    return { name, size: (await fsp.stat(file)).size, createdAt };
  } catch (error) {
    await fsp.rm(partial, { force: true });
    throw error;
  } finally {
    await fsp.rm(snapshot, { force: true });
  }
}

/** The backups in the folder, newest first */
export async function listBackups(paths: BackupPaths): Promise<BackupSummary[]> {
  const names = (await listFiles(paths.backupsDir)).filter((name) => BACKUP_NAME.test(name));
  const found = await Promise.all(names.map(async (name) => {
    const stat = await fsp.stat(path.join(paths.backupsDir, name));
    return { name, size: stat.size, createdAt: stat.mtime };
  }));
  return found.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** The full path of a backup, if the name is one this app made and the file exists */
export function backupFile(paths: BackupPaths, name: string): string {
  if (!BACKUP_NAME.test(name)) throw new BackupError('Unknown backup', 404);
  return path.join(paths.backupsDir, name);
}

/**
 * Unpack an archive into a new folder and check it: the format, the version, the checksum of each file,
 * that no file is missing or extra, and that the database is intact. Nothing outside the folder is written
 */
async function stageBackup(archive: string, paths: BackupPaths): Promise<{ staging: string; manifest: BackupManifest }> {
  const staging = path.join(paths.backupsDir, `.restore-${randomUUID()}`);
  await fsp.mkdir(path.join(staging, 'database'), { recursive: true, mode: 0o700 });
  await fsp.mkdir(path.join(staging, 'uploads'), { recursive: true, mode: 0o700 });
  await fsp.mkdir(path.join(staging, 'fonts'), { recursive: true, mode: 0o700 });
  await fsp.mkdir(path.join(staging, 'form-uploads'), { recursive: true, mode: 0o700 });

  try {
    const seen = new Set<string>();
    const unpacker = extract();
    unpacker.on('entry', (header, stream, next) => {
      if (header.type !== 'file' || (header.name !== MANIFEST_ENTRY && !ALLOWED_ENTRY.test(header.name)) || seen.has(header.name)) {
        stream.resume();
        next(new BackupError(`This archive has an entry that is not allowed: ${header.name}`));
        return;
      }
      seen.add(header.name);
      const target = path.join(staging, header.name);
      pipeline(stream, fs.createWriteStream(target, { mode: 0o600 })).then(() => next(), next);
    });
    try {
      await pipeline(fs.createReadStream(archive), unpacker);
    } catch (error) {
      if (error instanceof BackupError) throw error;
      const reason = error instanceof Error ? error.message : 'unknown error';
      throw new BackupError(`This file cannot be read as a PagePress backup: ${reason}`);
    }

    const raw = await fsp.readFile(path.join(staging, MANIFEST_ENTRY), 'utf8').catch(() => null);
    if (raw === null) throw new BackupError('This file is not a PagePress backup: the manifest is missing');

    const parsed = manifestSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) throw new BackupError('This file is not a PagePress backup: the manifest is not valid');
    const manifest = parsed.data;

    if (manifest.format !== BACKUP_FORMAT || manifest.formatVersion !== BACKUP_FORMAT_VERSION) {
      throw new BackupError(`This backup has format ${manifest.formatVersion}, and this version of PagePress reads format ${BACKUP_FORMAT_VERSION}`);
    }
    const current = APP_VERSION;
    if (compareVersions(manifest.appVersion, current) > 0) {
      throw new BackupError(`This backup was made by PagePress ${manifest.appVersion}. Update PagePress to ${manifest.appVersion} or later to restore it`);
    }

    const listed = new Set(manifest.files.map((f) => f.path));
    if (!listed.has(DATABASE_ENTRY)) throw new BackupError('This backup has no database');
    if (seen.size !== listed.size + 1 || [...listed].some((name) => !seen.has(name))) {
      throw new BackupError('The files in this backup do not match its manifest. The backup is damaged');
    }

    for (const file of manifest.files) {
      const local = path.join(staging, file.path);
      const stat = await fsp.stat(local);
      if (stat.size !== file.size || (await sha256Of(local)) !== file.sha256) {
        throw new BackupError(`The checksum of ${file.path} does not match. The backup is damaged`);
      }
    }

    await checkDatabase(path.join(staging, DATABASE_ENTRY));
    return { staging, manifest };
  } catch (error) {
    await fsp.rm(staging, { recursive: true, force: true });
    throw error;
  }
}

/** The database must open and pass SQLite's own check */
async function checkDatabase(file: string): Promise<void> {
  const client = createClient({ url: `file:${file}` });
  try {
    const check = await client.execute('PRAGMA integrity_check');
    const verdict = String(check.rows[0]?.integrity_check ?? '');
    if (verdict !== 'ok') throw new BackupError(`The database in this backup is damaged: ${verdict}`);

    const tables = await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pages'");
    if (tables.rows.length === 0) throw new BackupError('The database in this backup is not a PagePress database');
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError('The database in this backup cannot be opened. The backup is damaged');
  } finally {
    client.close();
  }
}

/** Check an archive without changing anything. Throws a BackupError when it is not usable */
export async function verifyBackup(archive: string, paths: BackupPaths): Promise<BackupManifest> {
  const { staging, manifest } = await stageBackup(archive, paths);
  await fsp.rm(staging, { recursive: true, force: true });
  return manifest;
}

/** Replace the contents of a folder with the files of another folder */
async function replaceFolder(target: string, source: string, names: string[]): Promise<void> {
  await fsp.mkdir(target, { recursive: true });
  for (const name of await listFiles(target)) await fsp.rm(path.join(target, name), { force: true });
  for (const name of names) await fsp.rename(path.join(source, name), path.join(target, name));
}

/**
 * Replace the database, the uploads and the fonts with the ones in an archive. The current state is backed up
 * first, and if that fails nothing is replaced. The server must not be running: stop it before restoring
 */
export async function restoreBackup(archive: string, paths: BackupPaths): Promise<RestoreResult> {
  const { staging, manifest } = await stageBackup(archive, paths);

  try {
    const hasDatabase = fs.existsSync(paths.databaseFile);
    const safety = hasDatabase ? await createBackup(paths) : null;

    for (const suffix of ['', '-wal', '-shm']) await fsp.rm(paths.databaseFile + suffix, { force: true });
    await fsp.rename(path.join(staging, DATABASE_ENTRY), paths.databaseFile);

    await replaceFolder(paths.uploadsDir, path.join(staging, 'uploads'), await listFiles(path.join(staging, 'uploads')));
    await replaceFolder(paths.fontsDir, path.join(staging, 'fonts'), await listFiles(path.join(staging, 'fonts')));
    await replaceFolder(paths.formUploadsDir, path.join(staging, 'form-uploads'), await listFiles(path.join(staging, 'form-uploads')));
    await replaceFolder(paths.privateUploadsDir, path.join(staging, 'private-uploads'), await listFiles(path.join(staging, 'private-uploads')));

    return { safetyBackup: safety?.name ?? null, files: manifest.files.length };
  } finally {
    await fsp.rm(staging, { recursive: true, force: true });
  }
}
