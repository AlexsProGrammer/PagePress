// PagePress v0.0.25 - 2026-12-30

import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { env } from './env.js';
import * as schema from './schema.js';
import * as fs from 'fs';
import * as path from 'path';
import { migrateDatabase, type MigrationLogger } from './migrate.js';
import { seedDatabase } from './seed.js';
import { normalizeStoredData } from './normalize-data.js';

export * from './schema.js';

/**
 * Database instance type
 */
export type DatabaseInstance = LibSQLDatabase<typeof schema>;

// Ensure data directory exists
const dataDir = path.dirname(env.DATABASE_URL.replace('file:', ''));
if (dataDir && dataDir !== '.' && !fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Ensure uploads directory exists
const uploadsDir = path.join(dataDir || './data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Font files of the theme, next to the uploads so that one volume holds both
const fontsDir = path.join(dataDir || './data', 'fonts');
if (!fs.existsSync(fontsDir)) {
  fs.mkdirSync(fontsDir, { recursive: true });
}

/**
 * LibSQL client connection
 */
const client: Client = createClient({
  url: `file:${env.DATABASE_URL}`,
});

/**
 * Drizzle ORM database instance
 */
export const db: DatabaseInstance = drizzle(client, { schema });

/** For the few things Drizzle cannot do: migrations of plugins and the list of their tables */
export function getClient(): Client {
  return client;
}

/**
 * Get the uploads directory path
 */
/** Files that only some may see. Next to the uploads, and never served as they are */
export function getPrivateUploadsDir(): string {
  const dir = path.join(path.dirname(getUploadsDir()), 'private-uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getUploadsDir(): string {
  return uploadsDir;
}

export function getFontsDir(): string {
  return fontsDir;
}

/**
 * Upgrade the database to the current schema and add the default data
 */
export async function initializeDatabase(log?: MigrationLogger): Promise<void> {
  // Enable WAL mode for better concurrent read performance
  await client.execute('PRAGMA journal_mode=WAL');
  await client.execute('PRAGMA busy_timeout=5000');

  await migrateDatabase(client, { databaseFile: env.DATABASE_URL.replace('file:', ''), log });
  await normalizeStoredData(db);
  await seedDatabase(db);
}

/**
 * Check if database is connected and working
 */
export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    const result = await client.execute('SELECT 1');
    return result.rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Close database connection gracefully
 */
export function closeDatabase(): void {
  client.close();
}
