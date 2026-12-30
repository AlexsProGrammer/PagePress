// Runs before every test file.
// lib/db.ts opens the database when it is imported, so the environment must be set first:
// this file must not import app code at the top level.

import { afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const dataDir = mkdtempSync(join(tmpdir(), 'pagepress-test-'));

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = join(dataDir, 'test.db');

afterAll(async () => {
  const { closeDatabase } = await import('../lib/db.js');
  closeDatabase();
  rmSync(dataDir, { recursive: true, force: true });
});
