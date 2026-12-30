// PagePress v0.0.37 - 2026-12-30
// Command `pnpm backup`: writes a backup file of the database, the uploads and the fonts to data/backups

import { createBackup, currentBackupPaths } from '../lib/backup.js';

const paths = currentBackupPaths();

try {
  const backup = await createBackup(paths);
  console.log(`Backup written: ${paths.backupsDir}/${backup.name} (${backup.size} bytes)`);
  console.log('It contains password hashes and personal data. Keep it private.');
} catch (error) {
  console.error(`Backup failed. ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
