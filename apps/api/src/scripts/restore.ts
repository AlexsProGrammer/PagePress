// PagePress v0.0.37 - 2026-12-30
// Command `pnpm restore <file> [--yes]`: replaces the database, the uploads and the fonts with a backup.
// The current state is backed up first. The server must be stopped

import * as path from 'path';
import * as readline from 'readline/promises';
import { env } from '../lib/env.js';
import { currentBackupPaths, restoreBackup } from '../lib/backup.js';

/** True when a PagePress server answers on the port, so that the database must not be replaced under it */
async function serverIsRunning(): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${env.PORT}/pp-admin/api/health`, { signal: AbortSignal.timeout(1000) });
    return response.ok;
  } catch {
    return false;
  }
}

const args = process.argv.slice(2);
const yes = args.includes('--yes');
const input = args.find((arg) => !arg.startsWith('--'));

if (!input) {
  console.error('Usage: pnpm restore <backup-file.tar> [--yes]');
  process.exit(1);
}

// pnpm runs the script in apps/api, so the path is resolved from the folder where pnpm was started
const archive = path.resolve(process.env.INIT_CWD ?? process.cwd(), input);

if (await serverIsRunning()) {
  console.error(`A PagePress server is running on port ${env.PORT}. Stop it before restoring.`);
  process.exit(1);
}

if (!yes) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`This replaces the current database, uploads and fonts with ${archive}.\nType RESTORE to continue: `);
  rl.close();
  if (answer.trim() !== 'RESTORE') {
    console.log('Restore cancelled.');
    process.exit(0);
  }
}

try {
  const result = await restoreBackup(archive, currentBackupPaths());
  console.log(`Restored ${result.files} files.`);
  if (result.safetyBackup) console.log(`The state before the restore is kept in backups/${result.safetyBackup}`);
} catch (error) {
  // Nothing is replaced before the archive is checked, so the message is all that is left to say
  console.error(`Restore failed. Nothing was replaced. ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
