// The repeating jobs of PagePress itself

import { defineMemberJobs } from './members.js';
import * as fsp from 'fs/promises';
import { and, eq, lt, lte } from 'drizzle-orm';
import { db } from './db.js';
import { accountTokens, entryRevisions, pageRevisions, globalElementRevisions } from './schema.js';
import { defineJob, pruneJobs } from './jobs.js';
import { cleanupExpiredSessions } from './auth.js';
import { purgeExpiredTrash } from './trash.js';
import { pruneActivityLogs } from './activity-log.js';
import { defineEmailJob, pruneEmailLog } from './email.js';
import { defineSchedulingJob } from './scheduling.js';
import { defineAccountJobs } from './account.js';
import { BACKUP_AUTO_NAME, createBackup, currentBackupPaths, listBackups, backupFile } from './backup.js';
import { getSettings } from './settings-service.js';
import { defineFormActionJob } from './form-actions.js';
import { pruneSubmissions } from './submissions.js';

/** Automatic saves are only kept this long. Published and replaced versions stay */
export const AUTOSAVE_DAYS = 90;

export async function pruneAutosaves(now = new Date()): Promise<void> {
  const before = new Date(now.getTime() - AUTOSAVE_DAYS * 86_400_000);
  for (const table of [pageRevisions, globalElementRevisions, entryRevisions as unknown as typeof pageRevisions]) {
    await db.delete(table).where(and(eq(table.kind, 'autosave'), lt(table.createdAt, before)));
  }
}

/** Make today's backup and keep the newest ones. Backups made by a person or before a reset are never deleted */
export async function dailyBackup(): Promise<void> {
  const { backupKeep } = await getSettings();
  if (backupKeep === 0) return;
  const paths = currentBackupPaths();
  await createBackup(paths, undefined, { automatic: true });
  const automatic = (await listBackups(paths)).filter((backup) => BACKUP_AUTO_NAME.test(backup.name));
  // The names start with the time, so they sort by age also when the files were copied
  automatic.sort((a, b) => b.name.localeCompare(a.name));
  for (const old of automatic.slice(backupKeep)) await fsp.rm(backupFile(paths, old.name), { force: true });
}

export function defineCoreJobs(): void {
  defineEmailJob();
  defineSchedulingJob();
  defineAccountJobs();
  defineFormActionJob();
  defineMemberJobs();
  defineJob('core.sessions', {
    schedule: '*/15 * * * *',
    handler: async () => {
      await cleanupExpiredSessions();
      await db.delete(accountTokens).where(lte(accountTokens.expiresAt, new Date()));
    },
  });
  defineJob('core.trash', { schedule: 'hourly', handler: () => purgeExpiredTrash() });
  defineJob('core.cleanup', {
    schedule: 'daily',
    handler: async () => {
      await pruneActivityLogs();
      await pruneEmailLog();
      await pruneJobs();
      await pruneAutosaves();
      await pruneSubmissions();
    },
  });
  defineJob('core.backup', { schedule: '30 2 * * *', handler: () => dailyBackup() });
}
