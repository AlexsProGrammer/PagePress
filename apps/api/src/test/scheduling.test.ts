// Scheduled publishing, and the daily backup

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { pages } from '../lib/schema.js';
import { runDueJobs } from '../lib/jobs.js';
import { saveSettings } from '../lib/settings-service.js';
import { dailyBackup } from '../lib/maintenance.js';
import { createBackup, currentBackupPaths, listBackups, BACKUP_AUTO_NAME } from '../lib/backup.js';

const API = '/pp-admin/api';

describe('scheduled publishing', () => {
  let app: FastifyInstance;
  let editor: TestSession;

  beforeAll(async () => {
    app = await createTestApp();
    editor = await loginAs(app, 'editor');
    await saveSettings({ timezone: 'Europe/Vienna' });
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  const call = (method: 'POST' | 'PUT' | 'GET', url: string, payload?: object, session = editor) =>
    app.inject({ method, url: `${API}${url}`, cookies: session.cookies, ...(payload ? { payload } : {}) });
  const create = async (title: string) => (await call('POST', '/pages', { title })).json().data.page.id as string;
  const page = async (id: string) => (await db.select().from(pages).where(eq(pages.id, id)))[0]!;

  it('publishes at 9:00 local time, also after the change to summer time', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-27T12:00:00Z') });
    // The session of the real clock has ended by then
    editor = await loginAs(app, 'editor');
    const id = await create('Spring');
    const response = await call('PUT', `/pages/${id}/schedule`, { at: '2027-03-28T09:00' });
    expect(response.json().data.scheduledAt).toBe('2027-03-28T07:00:00.000Z');

    await runDueJobs(new Date('2027-03-28T06:59:59Z'));
    expect((await page(id)).published).toBe(false);
    await runDueJobs(new Date('2027-03-28T07:00:00Z'));
    expect(await page(id)).toMatchObject({ published: true, scheduledAt: null });
    vi.useRealTimers();
    editor = await loginAs(app, 'editor');
  });

  it('can be moved and cancelled, and needs pages.publish and a time to come', async () => {
    const id = await create('Later');
    expect((await call('PUT', `/pages/${id}/schedule`, { at: '2020-01-01T09:00' })).statusCode).toBe(400);
    expect((await call('PUT', `/pages/${id}/schedule`, { at: 'tomorrow' })).statusCode).toBe(400);
    const viewer = await loginAs(app, 'viewer');
    expect((await call('PUT', `/pages/${id}/schedule`, { at: '2099-01-01T09:00' }, viewer)).statusCode).toBe(403);

    await call('PUT', `/pages/${id}/schedule`, { at: '2099-01-01T09:00' });
    await call('PUT', `/pages/${id}/schedule`, { at: null });
    await runDueJobs(new Date('2099-01-02T00:00:00Z'));
    expect((await page(id)).published).toBe(false);
  });

  it('keeps the number of daily backups and leaves the others', async () => {
    await saveSettings({ backupKeep: 2 });
    const manual = await createBackup(currentBackupPaths());
    for (let day = 1; day <= 3; day++) {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(`2027-01-0${day}T02:30:00Z`) });
      await dailyBackup();
    }
    vi.useRealTimers();
    const names = (await listBackups(currentBackupPaths())).map((backup) => backup.name);
    expect(names.filter((name) => BACKUP_AUTO_NAME.test(name)).sort().map((name) => name.slice(15, 25))).toEqual(['2027-01-02', '2027-01-03']);
    expect(names).toContain(manual.name);
  });
});
