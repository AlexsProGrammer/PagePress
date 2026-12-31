// Jobs: work that runs later, stored in the database. One server process runs them one after another.
// A job may run twice after a crash, so every handler must be written so that this does no harm

import { randomUUID } from 'crypto';
import { and, asc, eq, inArray, isNotNull, lt, lte, or, sql } from 'drizzle-orm';
import { db } from './db.js';
import { jobs, type JobRow } from './schema.js';
import { getSettings } from './settings-service.js';
import { nextRun, parseCron } from './cron.js';

export const MAX_ATTEMPTS = 5;
/** The pause before attempt 2, 3, 4 and 5 */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
const LOCK_MS = 10 * 60_000;
const TIMEOUT_MS = 5 * 60_000;
const POLL_MS = 5_000;

export type JobHandler = (payload: unknown, job: JobRow) => unknown;

export interface JobDefinition {
  handler: JobHandler;
  /** `hourly`, `daily` or cron text. Makes it a repeating job */
  schedule?: string;
  /** Called when the job is given up */
  onFailed?: (payload: unknown, error: string) => unknown;
}

export interface JobLogger {
  info: (message: string) => void;
  error: (message: string) => void;
}

const definitions = new Map<string, JobDefinition>();
let logger: JobLogger = { info: () => undefined, error: (message) => console.error(message) };

export function defineJob(type: string, definition: JobDefinition): void {
  if (definition.schedule) parseCron(definition.schedule);
  definitions.set(type, definition);
}

/** Jobs of these types wait until somebody defines them again */
export function undefineJobs(prefix: string): void {
  for (const type of definitions.keys()) if (type.startsWith(prefix)) definitions.delete(type);
}

export interface AddJobOptions {
  runAt?: Date;
  /** A waiting job with the same key is replaced */
  uniqueKey?: string;
  maxAttempts?: number;
}

/** Store a job. Returns its ID */
export async function addJob(type: string, payload: unknown = null, options: AddJobOptions = {}): Promise<string> {
  const now = new Date();
  const values = {
    type,
    payload,
    runAt: options.runAt ?? now,
    status: 'pending' as const,
    attempts: 0,
    maxAttempts: options.maxAttempts ?? MAX_ATTEMPTS,
    lastError: null,
    lockedUntil: null,
    failedAt: null,
    finishedAt: null,
  };
  const [row] = await db.insert(jobs)
    .values({ id: randomUUID(), ...values, uniqueKey: options.uniqueKey ?? null, createdAt: now })
    .onConflictDoUpdate({ target: jobs.uniqueKey, set: values })
    .returning({ id: jobs.id });
  return row!.id;
}

async function timeZone(): Promise<string> {
  return (await getSettings()).timezone;
}

/** Create the rows of repeating jobs, and move those whose schedule changed */
export async function ensureRepeating(now = new Date()): Promise<void> {
  const zone = await timeZone();
  for (const [type, { schedule }] of definitions) {
    if (!schedule) continue;
    const uniqueKey = `repeat:${type}`;
    const [row] = await db.select({ schedule: jobs.schedule }).from(jobs).where(eq(jobs.uniqueKey, uniqueKey));
    if (row?.schedule === schedule) continue;
    const runAt = nextRun(schedule, now, zone);
    await db.insert(jobs)
      .values({ id: randomUUID(), type, runAt, schedule, uniqueKey, createdAt: now })
      .onConflictDoUpdate({ target: jobs.uniqueKey, set: { schedule, runAt } });
  }
}

/** Take one due job with one statement, so that no job is taken twice */
async function claim(now: Date, id?: string): Promise<JobRow | undefined> {
  const types = [...definitions.keys()];
  if (types.length === 0) return undefined;
  const due = db.select({ id: jobs.id }).from(jobs)
    .where(and(
      inArray(jobs.type, types),
      id ? eq(jobs.id, id) : undefined,
      or(
        and(eq(jobs.status, 'pending'), lte(jobs.runAt, now)),
        and(eq(jobs.status, 'running'), lt(jobs.lockedUntil, now)),
      ),
    ))
    .orderBy(asc(jobs.runAt))
    .limit(1);
  const [job] = await db.update(jobs)
    .set({ status: 'running', attempts: sql`${jobs.attempts} + 1`, lockedUntil: new Date(now.getTime() + LOCK_MS) })
    .where(sql`${jobs.id} = (${due})`)
    .returning();
  return job;
}

/** Only while the job is still ours: adding it again in the meantime starts it over */
const stillOurs = (job: JobRow) => and(eq(jobs.id, job.id), eq(jobs.status, 'running'), eq(jobs.lockedUntil, job.lockedUntil!));

async function succeed(job: JobRow, now: Date): Promise<void> {
  const values = job.schedule
    ? { status: 'pending' as const, attempts: 0, lockedUntil: null, lastError: null, failedAt: null, finishedAt: now, runAt: nextRun(job.schedule, now, await timeZone()) }
    // The payload is not needed any more, and may hold personal data
    : { status: 'done' as const, lockedUntil: null, lastError: null, payload: null, uniqueKey: null, finishedAt: now };
  await db.update(jobs).set(values).where(stillOurs(job));
}

async function fail(job: JobRow, error: unknown, now: Date): Promise<void> {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
  const giveUp = job.attempts >= job.maxAttempts;
  let values: Partial<JobRow>;
  if (!giveUp) {
    const delay = RETRY_DELAYS_MS[Math.min(job.attempts, RETRY_DELAYS_MS.length) - 1]!;
    values = { status: 'pending', lockedUntil: null, lastError: message, runAt: new Date(now.getTime() + delay) };
  } else if (job.schedule) {
    // The next time gets its own attempts. The notice stays until one succeeds
    values = { status: 'pending', attempts: 0, lockedUntil: null, lastError: message, failedAt: now, runAt: nextRun(job.schedule, now, await timeZone()) };
  } else {
    values = { status: 'failed', lockedUntil: null, lastError: message, failedAt: now, uniqueKey: null, finishedAt: now };
  }
  const { rowsAffected } = await db.update(jobs).set(values).where(stillOurs(job));
  logger.error(`Job ${job.type} failed (attempt ${job.attempts}): ${message}`);
  if (giveUp && rowsAffected > 0) await definitions.get(job.type)?.onFailed?.(job.payload, message);
}

async function execute(job: JobRow, now: Date): Promise<void> {
  const definition = definitions.get(job.type)!;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A job that took the server down every time is not tried for ever
    if (job.attempts > job.maxAttempts) throw new Error(job.lastError ?? 'The server stopped while this job ran');
    await Promise.race([
      Promise.resolve().then(() => definition.handler(job.payload, job)),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('The job took too long')), TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    await fail(job, error, now);
    return;
  } finally {
    clearTimeout(timer);
  }
  await succeed(job, now);
}

/** Run everything that is due. Returns how many jobs ran. `now` is for tests */
export async function runDueJobs(now?: Date): Promise<number> {
  let count = 0;
  for (; count < 100; count++) {
    const at = now ?? new Date();
    const job = await claim(at);
    if (!job) break;
    await execute(job, at);
  }
  return count;
}

/** Run one job now, if it is waiting and nobody has it */
export async function runJob(id: string, now = new Date()): Promise<void> {
  const job = await claim(now, id);
  if (job) await execute(job, now);
}

/** After a restart, nothing is running: what was interrupted runs again */
export async function releaseInterrupted(): Promise<void> {
  await db.update(jobs).set({ status: 'pending', lockedUntil: null }).where(eq(jobs.status, 'running'));
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<unknown> = Promise.resolve();
let stopped = true;

export async function startJobRunner(log: JobLogger): Promise<void> {
  logger = log;
  if (!stopped) return;
  stopped = false;
  await releaseInterrupted();
  const tick = () => {
    running = (async () => {
      await ensureRepeating();
      await runDueJobs();
    })()
      .catch((error: unknown) => logger.error(`Job runner: ${String(error)}`))
      .finally(() => {
        if (stopped) return;
        timer = setTimeout(tick, POLL_MS);
        timer.unref();
      });
  };
  tick();
}

/** Waits a moment for the running job. What does not finish runs again after the restart */
export async function stopJobRunner(): Promise<void> {
  stopped = true;
  if (timer) clearTimeout(timer);
  timer = null;
  await Promise.race([running, new Promise((resolve) => setTimeout(resolve, 10_000).unref())]);
}

/** The jobs that were given up, newest first */
export async function failedJobs(): Promise<JobRow[]> {
  return db.select().from(jobs).where(isNotNull(jobs.failedAt)).orderBy(sql`${jobs.failedAt} DESC`).limit(100);
}

/** Try a given up job again */
export async function retryJob(id: string): Promise<boolean> {
  const { rowsAffected } = await db.update(jobs)
    .set({ status: 'pending', attempts: 0, failedAt: null, runAt: new Date(), finishedAt: null })
    .where(and(eq(jobs.id, id), isNotNull(jobs.failedAt)));
  return rowsAffected > 0;
}

/** Forget that a job was given up. A repeating job stays */
export async function dismissJob(id: string): Promise<boolean> {
  const removed = await db.delete(jobs).where(and(eq(jobs.id, id), eq(jobs.status, 'failed')));
  const cleared = await db.update(jobs).set({ failedAt: null }).where(and(eq(jobs.id, id), isNotNull(jobs.failedAt)));
  return removed.rowsAffected + cleared.rowsAffected > 0;
}

/** Done jobs are kept a week, given up ones 30 days */
export async function pruneJobs(now = new Date()): Promise<void> {
  const day = 86_400_000;
  await db.delete(jobs).where(or(
    and(eq(jobs.status, 'done'), lt(jobs.finishedAt, new Date(now.getTime() - 7 * day))),
    and(eq(jobs.status, 'failed'), lt(jobs.failedAt, new Date(now.getTime() - 30 * day))),
  ));
}
