// Jobs: retries, interrupted jobs, repeating jobs, and the times of schedules

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { zonedToUtc, parseWallTime } from '@pagepress/types';
import { createTestApp } from './helpers.js';
import { db } from '../lib/db.js';
import { emailLog, jobs } from '../lib/schema.js';
import { createContext, unload } from '../lib/plugins/runtime.js';
import type { Manifest } from '../lib/plugins/manifest.js';
import { nextRun } from '../lib/cron.js';
import {
  addJob, defineJob, dismissJob, ensureRepeating, failedJobs, releaseInterrupted, retryJob, runDueJobs, undefineJobs,
  RETRY_DELAYS_MS,
} from '../lib/jobs.js';

const row = async (id: string) => (await db.select().from(jobs).where(eq(jobs.id, id)))[0]!;

describe('jobs', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { await app.close(); });

  it('runs an interrupted job again after the restart, once', async () => {
    let runs = 0;
    defineJob('test.once', { handler: () => { runs++; } });
    const id = await addJob('test.once', { n: 1 });
    // The server stopped while the job ran: it is still taken
    await db.update(jobs).set({ status: 'running', attempts: 1, lockedUntil: new Date(Date.now() + 600_000) }).where(eq(jobs.id, id));
    await runDueJobs();
    expect(runs).toBe(0);

    await releaseInterrupted();
    await runDueJobs();
    await runDueJobs();
    expect(runs).toBe(1);
    expect(await row(id)).toMatchObject({ status: 'done', attempts: 2, payload: null });
  });

  it('takes a job only once, also when asked twice at the same time', async () => {
    let runs = 0;
    defineJob('test.twice', { handler: () => { runs++; } });
    await addJob('test.twice');
    await Promise.all([runDueJobs(), runDueJobs()]);
    expect(runs).toBe(1);
  });

  it('retries with growing pauses and gives up after 5 attempts', async () => {
    let runs = 0;
    defineJob('test.fails', { handler: () => { runs++; throw new Error('broken'); } });
    const id = await addJob('test.fails');
    let now = new Date();
    for (let attempt = 1; attempt < 5; attempt++) {
      await runDueJobs(now);
      expect(runs).toBe(attempt);
      const wait = (await row(id)).runAt.getTime() - now.getTime();
      expect(wait).toBe(RETRY_DELAYS_MS[attempt - 1]);
      await runDueJobs(new Date(now.getTime() + wait - 1000));
      expect(runs).toBe(attempt);
      now = new Date(now.getTime() + wait);
    }
    await runDueJobs(now);
    expect(await row(id)).toMatchObject({ status: 'failed', attempts: 5, lastError: 'broken' });
    expect((await failedJobs()).map((job) => job.id)).toContain(id);

    expect(await retryJob(id)).toBe(true);
    await runDueJobs();
    expect(runs).toBe(6);
    await db.update(jobs).set({ status: 'failed', failedAt: new Date() }).where(eq(jobs.id, id));
    expect(await dismissJob(id)).toBe(true);
    expect(await failedJobs()).toEqual([]);
    undefineJobs('test.fails');
  });

  it('replaces a waiting job with the same key', async () => {
    const seen: unknown[] = [];
    defineJob('test.key', { handler: (payload) => { seen.push(payload); } });
    await addJob('test.key', 1, { uniqueKey: 'k' });
    await addJob('test.key', 2, { uniqueKey: 'k' });
    await runDueJobs();
    await addJob('test.key', 3, { uniqueKey: 'k' });
    await runDueJobs();
    expect(seen).toEqual([2, 3]);
  });

  it('runs a missed repeating job once', async () => {
    let runs = 0;
    defineJob('test.hourly', { schedule: 'hourly', handler: () => { runs++; } });
    const start = new Date('2026-03-01T10:30:00Z');
    await ensureRepeating(start);
    // The server was off for ten hours
    const later = new Date('2026-03-01T20:30:00Z');
    await runDueJobs(later);
    await runDueJobs(later);
    expect(runs).toBe(1);
    const [next] = await db.select().from(jobs).where(eq(jobs.uniqueKey, 'repeat:test.hourly'));
    expect(next!.runAt.toISOString()).toBe('2026-03-01T21:00:00.000Z');
    undefineJobs('test.hourly');
  });

  it('refuses a schedule that is not one', () => {
    expect(() => defineJob('test.bad', { schedule: 'often', handler: () => undefined })).toThrow(/schedule/);
    expect(() => defineJob('test.bad', { schedule: '99 * * * *', handler: () => undefined })).toThrow(/bad field/);
  });
});

describe('pp.jobs and pp.email', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { await app.close(); });

  it('runs jobs of a plugin while it is loaded, and sends its email', async () => {
    const pp = createContext({ id: 'demo', version: '1.0.0', name: 'Demo' } as Manifest, { setup: () => undefined }).context;
    const seen: unknown[] = [];
    pp.jobs.define('greet', async (payload) => {
      seen.push(payload);
      await pp.email.send({ to: 'someone@example.test', subject: 'Hello', text: 'From a plugin' });
    });
    await pp.jobs.add('greet', 'a');
    await runDueJobs();
    expect(seen).toEqual(['a']);
    expect((await db.select().from(emailLog))[0]).toMatchObject({ subject: 'Hello', status: 'captured' });

    unload('demo');
    await pp.jobs.add('greet', 'b');
    expect(await runDueJobs()).toBe(0);
  });
});

describe('times', () => {
  const vienna = 'Europe/Vienna';
  const at = (wall: string) => zonedToUtc(parseWallTime(wall), vienna).toISOString();

  it('knows summer and winter time', () => {
    expect(at('2027-03-27T09:00')).toBe('2027-03-27T08:00:00.000Z');
    expect(at('2027-03-28T09:00')).toBe('2027-03-28T07:00:00.000Z');
    expect(at('2027-10-31T09:00')).toBe('2027-10-31T08:00:00.000Z');
    // Skipped by the clock: the same time after the jump. Coming twice: the first one
    expect(at('2027-03-28T02:30')).toBe('2027-03-28T01:30:00.000Z');
    expect(at('2027-10-31T02:30')).toBe('2027-10-31T00:30:00.000Z');
  });

  it('keeps the wall time of a schedule across the change', () => {
    expect(nextRun('daily', new Date('2027-03-27T02:00:00Z'), vienna).toISOString()).toBe('2027-03-28T01:00:00.000Z');
    expect(nextRun('*/15 * * * *', new Date('2027-01-01T10:07:00Z'), vienna).toISOString()).toBe('2027-01-01T10:15:00.000Z');
    // Monday
    expect(nextRun('0 9 * * 1', new Date('2027-01-01T00:00:00Z'), 'UTC').toISOString()).toBe('2027-01-04T09:00:00.000Z');
  });
});
