// Backup routes: super admins only. A backup is listed, downloaded and deleted, and a name that is not a backup is refused

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { BACKUP_NAME } from '../lib/backup.js';

describe('backup routes', () => {
  let app: FastifyInstance;
  let owner: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await loginAs(app, 'super_admin');
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses everyone but a super admin', async () => {
    const admin = await loginAs(app, 'admin');
    expect((await app.inject({ method: 'GET', url: '/pp-admin/api/backups', cookies: admin.cookies })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/pp-admin/api/backups', cookies: admin.cookies })).statusCode).toBe(403);
  });

  it('makes, lists, downloads and deletes a backup', async () => {
    const created = await app.inject({ method: 'POST', url: '/pp-admin/api/backups', cookies: owner.cookies });
    expect(created.statusCode).toBe(201);
    const { name } = created.json().data.backup;
    expect(name).toMatch(BACKUP_NAME);

    const listed = await app.inject({ method: 'GET', url: '/pp-admin/api/backups', cookies: owner.cookies });
    expect(listed.json().data.backups.map((b: { name: string }) => b.name)).toContain(name);

    const download = await app.inject({ method: 'GET', url: `/pp-admin/api/backups/${name}`, cookies: owner.cookies });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/x-tar');
    expect(download.headers['content-disposition']).toBe(`attachment; filename="${name}"`);
    expect(download.headers['cache-control']).toBe('no-store');
    expect(download.rawPayload.length).toBeGreaterThan(1024);

    const deleted = await app.inject({ method: 'DELETE', url: `/pp-admin/api/backups/${name}`, cookies: owner.cookies });
    expect(deleted.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/pp-admin/api/backups/${name}`, cookies: owner.cookies })).statusCode).toBe(404);
  });

  it('refuses a name that is not a backup name, such as a path outside the folder', async () => {
    const response = await app.inject({ method: 'GET', url: '/pp-admin/api/backups/..%2Fpagepress.db', cookies: owner.cookies });
    expect(response.statusCode).toBe(404);
  });
});
