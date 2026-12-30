// PagePress v0.0.37 - 2026-12-30
// Backup files: list, create, download and delete. Super admins only, as a backup holds every password hash

import * as fs from 'fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { audit } from '../lib/activity-log.js';
import { backupFile, createBackup, currentBackupPaths, listBackups } from '../lib/backup.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';

const nameSchema = z.object({ name: z.string() });

/** The file of a backup that exists. A name that is not a backup name is treated as missing */
async function existingBackup(name: string): Promise<string> {
  const file = backupFile(currentBackupPaths(), name);
  try {
    await fs.promises.access(file);
  } catch {
    throw new AppError(404, 'NOT_FOUND', 'This backup does not exist');
  }
  return file;
}

export async function backupsRoutes(fastify: FastifyInstance): Promise<void> {
  const superAdmin = { preHandler: [requireAuth, requireSuperAdmin] };

  /**
   * GET /backups - The backup files, newest first
   */
  fastify.get('/', superAdmin, async (_request, reply) => {
    const backups = await listBackups(currentBackupPaths());
    return reply.send({ success: true, data: { backups, folder: 'backups' } });
  });

  /**
   * POST /backups - Make a backup now
   */
  fastify.post('/', superAdmin, async (request, reply) => {
    let backup;
    try {
      backup = await createBackup(currentBackupPaths());
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      throw new AppError(500, 'BACKUP_FAILED', `The backup failed: ${reason}`);
    }
    await audit(request, 'backup.create', { type: 'backup', name: backup.name }, { size: backup.size });

    return reply.status(201).send({ success: true, data: { backup } });
  });

  /**
   * GET /backups/:name - Download a backup. It contains password hashes and personal data
   */
  fastify.get('/:name', superAdmin, async (request, reply) => {
    const { name } = nameSchema.parse(request.params);
    const file = await existingBackup(name);
    await audit(request, 'backup.download', { type: 'backup', name }, {});

    reply.header('Content-Type', 'application/x-tar');
    reply.header('Content-Disposition', `attachment; filename="${name}"`);
    reply.header('Cache-Control', 'no-store');
    return reply.send(fs.createReadStream(file));
  });

  /**
   * DELETE /backups/:name - Delete a backup file
   */
  fastify.delete('/:name', superAdmin, async (request, reply) => {
    const { name } = nameSchema.parse(request.params);
    const file = await existingBackup(name);
    await fs.promises.rm(file);
    await audit(request, 'backup.delete', { type: 'backup', name }, {});

    return reply.send({ success: true, data: { message: 'Backup deleted' } });
  });
}
