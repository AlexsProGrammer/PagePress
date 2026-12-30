// PagePress v0.0.25 - 2026-12-30
// Applies the migrations in ../drizzle at start, after a backup of the database

import type { Client } from '@libsql/client';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { bootstrapLegacyDatabase } from './legacy-bootstrap.js';

/** The same relative place in src/ and in the build */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../drizzle', import.meta.url));

const BACKUPS_TO_KEEP = 5;
const BACKUP_NAME = /^pagepress-[\dTZ-]+-before-(.+)\.db$/;
/** The table and columns drizzle-orm uses, so that its tools understand the record */
const RECORD_TABLE = '__drizzle_migrations';

export interface MigrationLogger {
  info(message: string): void;
  warn(message: string): void;
}

export interface MigrateOptions {
  databaseFile: string;
  migrationsDir?: string;
  log?: MigrationLogger;
}

export interface MigrateResult {
  applied: string[];
  backupFile?: string;
}

interface Migration {
  tag: string;
  statements: string[];
  hash: string;
  createdAt: number;
}

export class MigrationError extends Error {
  constructor(readonly migration: string, readonly backupFile: string | undefined, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    const backup = backupFile ? ` A backup from before the upgrade is at ${backupFile}` : '';
    super(`Database migration "${migration}" failed: ${reason}.${backup}`, { cause });
    this.name = 'MigrationError';
  }
}

function readMigrations(dir: string): Migration[] {
  const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as {
    entries: Array<{ tag: string }>;
  };
  // Same order as the journal
  return readMigrationFiles({ migrationsFolder: dir }).map((file, index) => ({
    tag: journal.entries[index]!.tag,
    statements: file.sql.filter((statement) => statement.trim() !== ''),
    hash: file.hash,
    createdAt: file.folderMillis,
  }));
}

async function listTables(client: Client): Promise<string[]> {
  const result = await client.execute(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
  );
  return result.rows.map((row) => String(row.name));
}

async function lastApplied(client: Client): Promise<number | null> {
  const result = await client.execute(`SELECT max(created_at) AS last FROM ${RECORD_TABLE}`);
  const last = result.rows[0]?.last;
  return last === null || last === undefined ? null : Number(last);
}

function recordStatement({ hash, createdAt }: Migration) {
  return { sql: `INSERT INTO ${RECORD_TABLE} (hash, created_at) VALUES (?, ?)`, args: [hash, createdAt] };
}

function listBackups(dir: string): Array<{ file: string; tag: string }> {
  return readdirSync(dir)
    .sort() // the names start with the time
    .flatMap((name) => {
      const tag = BACKUP_NAME.exec(name)?.[1];
      return tag ? [{ file: join(dir, name), tag }] : [];
    });
}

/**
 * Copy the database with VACUUM INTO, which includes what is still in the WAL file
 */
async function backupDatabase(client: Client, databaseFile: string, tag: string): Promise<string> {
  const dir = resolve(dirname(databaseFile), 'backups');
  // The copy holds password hashes and sessions
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `pagepress-${stamp}-before-${tag}.db`);

  try {
    await client.execute({ sql: 'VACUUM INTO ?', args: [file] });
  } catch (error) {
    rmSync(file, { force: true });
    throw new MigrationError(tag, undefined, error);
  }
  chmodSync(file, 0o600);

  // A server that restarts after a failed migration makes a copy each time. Keep the first
  // and the newest of them, so that they neither fill the disk nor push out older backups
  listBackups(dir)
    .filter((backup) => backup.tag === tag)
    .slice(1, -1)
    .forEach((backup) => rmSync(backup.file));

  return file;
}

function removeOldBackups(dir: string): void {
  listBackups(dir).slice(0, -BACKUPS_TO_KEEP).forEach((backup) => rmSync(backup.file));
}

/**
 * The old start code hid errors, and rebuilding a table drops columns it does not know.
 * So the result is compared with the baseline before it is accepted.
 */
async function assertMatchesBaseline(client: Client, migrationsDir: string): Promise<void> {
  const snapshot = JSON.parse(readFileSync(join(migrationsDir, 'meta', '0000_snapshot.json'), 'utf8')) as {
    tables: Record<string, { columns: Record<string, unknown> }>;
  };
  const problems: string[] = [];

  for (const [table, { columns }] of Object.entries(snapshot.tables)) {
    const result = await client.execute({ sql: 'SELECT name FROM pragma_table_info(?)', args: [table] });
    const actual = result.rows.map((row) => String(row.name));
    const expected = Object.keys(columns);
    problems.push(
      ...expected.filter((c) => !actual.includes(c)).map((c) => `column ${table}.${c} is missing`),
      ...actual.filter((c) => !expected.includes(c)).map((c) => `column ${table}.${c} is unknown`),
    );
  }

  if (problems.length > 0) throw new Error(`The database does not match the baseline: ${problems.join(', ')}`);
}

/**
 * Bring the database to the current schema.
 * An empty database runs every migration. A database from before migrations is first brought
 * to the baseline by the old start code. Each migration is one transaction.
 */
export async function migrateDatabase(client: Client, options: MigrateOptions): Promise<MigrateResult> {
  const { databaseFile, migrationsDir = MIGRATIONS_DIR, log } = options;
  const migrations = readMigrations(migrationsDir);

  const tables = await listTables(client);
  const isEmpty = tables.every((table) => table === RECORD_TABLE);
  const last = tables.includes(RECORD_TABLE) ? await lastApplied(client) : null;
  let pending = migrations.filter((migration) => last === null || migration.createdAt > last);

  const first = pending[0];
  if (!first) return { applied: [] };

  const applied = pending.map((migration) => migration.tag);
  const backupFile = isEmpty ? undefined : await backupDatabase(client, databaseFile, first.tag);
  if (backupFile) log?.info(`Database backup written to ${backupFile}`);

  await client.execute(
    `CREATE TABLE IF NOT EXISTS ${RECORD_TABLE} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`,
  );

  if (!isEmpty && last === null) {
    try {
      await bootstrapLegacyDatabase(client);
      await assertMatchesBaseline(client, migrationsDir);
      await client.execute(recordStatement(first));
    } catch (error) {
      throw new MigrationError(first.tag, backupFile, error);
    }
    pending = pending.slice(1);
  }

  for (const migration of pending) {
    try {
      // migrate() is one transaction with foreign keys switched off. They must be off:
      // rebuilding a table drops it, which would otherwise delete the rows that depend on it
      await client.migrate([...migration.statements, recordStatement(migration)]);
    } catch (error) {
      throw new MigrationError(migration.tag, backupFile, error);
    }
    log?.info(`Database migration applied: ${migration.tag}`);
  }

  const violations = await client.execute('PRAGMA foreign_key_check');
  if (violations.rows.length > 0) {
    log?.warn(`${violations.rows.length} database rows refer to rows that do not exist. Nothing was deleted.`);
  }
  if (backupFile) removeOldBackups(dirname(backupFile));

  return { applied, backupFile };
}
