// The activity log: every write route logs what it changes, or is on the exception list with a reason.
// Also: autosaves are not logged, old entries are deleted, and the log can be filtered by day.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import { randomUUID } from 'crypto';
import { and, eq, lt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createTestApp, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import { activityLogs } from '../lib/schema.js';
import { pruneActivityLogs } from '../lib/activity-log.js';

const routesDir = new URL('../routes/', import.meta.url);

/** Routes that write but do not log, with the reason. Anything else that writes must call a logging helper */
const NOT_LOGGED: Record<string, string> = {
  'page-versions.ts PUT /:id/draft': 'Autosave: the activity log holds what a person decides to do, not every save',
  'dynamic-data.ts POST /resolve': 'Only reads values and returns them. It writes nothing',
  'form-submit.ts POST /:formId': 'A visitor sends a form. The message itself is the record, and nobody is logged in',
  'script-errors.ts POST /': 'A page reports a script error by itself. It is kept at the script, not in the log',
  'section-templates.ts POST /export': 'Only reads templates and returns them. It writes nothing',
  'email.ts POST /templates/:name/preview': 'Renders the texts of the form and returns them. It writes nothing',
  'transfer.ts POST /report': 'Says what an import would do. It writes nothing',
  'query.ts POST /preview': 'Renders a loop for the canvas of the builder. It writes nothing',
  'starters.ts POST /:id/content': 'Fills in a starter layout and returns it. It writes nothing',
  'auth.ts POST /refresh': 'Extends the login session on use. Not a change to the site or to an account',
};

/** Routes whose handler logs through a helper of the same file. The helper must log */
const LOGGED_THROUGH: Record<string, string> = {
  'settings.ts PUT /': 'applyUpdate',
  'settings.ts PUT /:key': 'applyUpdate',
};

const WRITE_DECLARATION = /fastify\.(post|put|patch|delete)(?:<[^>]*>)?\(\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)?/g;
/**
 * The helpers that write the log, the raw insert that the user routes use, and what emits an action
 * that is logged (lib/core-hooks.ts). The entries of those actions are tested in hooks-api.test.ts
 */
const LOGGING_CALL = new RegExp([
  String.raw`\b(audit|logActivity|log|record)\(|INSERT INTO activity_logs`,
  String.raw`\b(publishPage|unpublishPage|trashPages|trashEntries|publishEntry|unpublishEntry|saveSettings|resetSetting|updateStoredTheme)\(`,
  // Shared with the public API (lib/page-write.ts, routes/media.ts)
  String.raw`\b(createPageFrom|updatePageFrom|uploadMedia|removeMedia)\(`,
  String.raw`emit\('(media\.uploaded|media\.deleted|user\.created|user\.login)'`,
].join('|'));

interface WriteRoute {
  key: string;
  logged: boolean;
}

/** Every write route declared in the route files, and whether its handler calls a logging helper */
function writeRoutes(): WriteRoute[] {
  const found: WriteRoute[] = [];
  for (const file of fs.readdirSync(routesDir).filter((name) => name.endsWith('.ts'))) {
    const source = fs.readFileSync(new URL(file, routesDir), 'utf8');
    const declarations = [...source.matchAll(WRITE_DECLARATION)];
    const starts = [...source.matchAll(/fastify\.\w+(?:<[^>]*>)?\(/g)].map((m) => m.index!);

    for (const match of declarations) {
      const method = match[1]!.toUpperCase();
      const url = match[2] ?? match[3] ?? match[4] ?? '';
      // The handler runs from this declaration to the next route declaration
      const next = starts.find((start) => start > match.index!) ?? source.length;
      const handler = source.slice(match.index!, next);
      found.push({ key: `${file} ${method} ${url}`, logged: LOGGING_CALL.test(handler) });
    }
  }
  return found;
}

describe('activity log', () => {
  it('finds the write routes of the API', () => {
    // A guard against the scan silently finding nothing
    expect(writeRoutes().length).toBeGreaterThan(50);
  });

  it('every write route logs what it changes, or is on the exception list with a reason', () => {
    const unlogged = writeRoutes()
      .filter((route) => !route.logged && !(route.key in NOT_LOGGED) && !(route.key in LOGGED_THROUGH))
      .map((route) => route.key);

    expect(unlogged).toEqual([]);
  });

  it('the exception list has no route that logs or no longer exists', () => {
    const routes = writeRoutes();
    const stale = Object.keys(NOT_LOGGED).filter((key) => {
      const route = routes.find((r) => r.key === key);
      return !route || route.logged;
    });
    expect(stale).toEqual([]);
  });

  it('the routes that log through a helper call it, and the helper writes the log', () => {
    for (const [key, helper] of Object.entries(LOGGED_THROUGH)) {
      const file = key.split(' ')[0]!;
      const source = fs.readFileSync(new URL(file, routesDir), 'utf8');
      const declared = writeRoutes().find((r) => r.key === key);
      expect(declared, key).toBeDefined();

      const start = source.indexOf(`function ${helper}(`);
      expect(start, `${helper} exists in ${file}`).toBeGreaterThan(-1);
      const body = source.slice(start, source.indexOf('\n}\n', start));
      expect(LOGGING_CALL.test(body), `${helper} logs`).toBe(true);
    }
  });

  describe('with the server', () => {
    let app: FastifyInstance;
    let owner: TestSession;

    beforeAll(async () => {
      app = await createTestApp();
      owner = await loginAs(app, 'super_admin');
    });

    afterAll(async () => {
      await app.close();
    });

    it('logs publishing and deletion, and not autosaves', async () => {
      const created = await app.inject({
        method: 'POST', url: '/pp-admin/api/pages', cookies: owner.cookies, payload: { title: 'Audit page' },
      });
      expect(created.statusCode).toBe(201);
      const { id } = created.json().data.page;

      const entriesFor = () => db.select().from(activityLogs).where(eq(activityLogs.entityId, id));

      // An autosave is a draft save: nothing is logged for it
      const autosave = await app.inject({
        method: 'PUT',
        url: `/pp-admin/api/pages/${id}/draft`,
        cookies: owner.cookies,
        payload: { contentJson: { ROOT: { type: { resolvedName: 'Container' }, isCanvas: true, props: {}, nodes: [], linkedNodes: {} } }, baseVersion: 1 },
      });
      expect(autosave.statusCode).toBe(200);
      expect((await entriesFor()).map((e) => e.action)).not.toContain('page.draft_save');

      const published = await app.inject({
        method: 'POST', url: `/pp-admin/api/pages/${id}/publish`, cookies: owner.cookies, payload: {},
      });
      expect(published.statusCode).toBe(200);
      const deleted = await app.inject({ method: 'DELETE', url: `/pp-admin/api/pages/${id}`, cookies: owner.cookies });
      expect(deleted.statusCode).toBe(200);

      const actions = (await entriesFor()).map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(['page.create', 'page.publish', 'page.delete']));
      expect(actions.some((action) => action.includes('draft_save'))).toBe(false);
      // The log names the page, and never holds its content
      const entry = (await entriesFor()).find((e) => e.action === 'page.delete');
      expect(entry?.entityName).toBe('Audit page');
      expect(JSON.stringify(entry?.details ?? {})).not.toContain('contentJson');
    });

    it('filters the log by area and by days, both ends included', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const todayResponse = await app.inject({
        method: 'GET', url: `/pp-admin/api/activity-logs?entityType=page&from=${today}&to=${today}`, cookies: owner.cookies,
      });
      expect(todayResponse.statusCode).toBe(200);
      const logs = todayResponse.json().data.logs as Array<{ entityType: string; createdAt: string }>;
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.every((log) => log.entityType === 'page')).toBe(true);

      const past = await app.inject({
        method: 'GET', url: `/pp-admin/api/activity-logs?from=${yesterday}&to=${yesterday}`, cookies: owner.cookies,
      });
      expect(past.json().data.logs).toHaveLength(0);

      const invalid = await app.inject({
        method: 'GET', url: `/pp-admin/api/activity-logs?from=${tomorrow}-99`, cookies: owner.cookies,
      });
      expect(invalid.statusCode).toBe(400);
    });

    it('deletes the entries older than the retention and keeps the recent ones', async () => {
      const now = new Date();
      const day = 24 * 60 * 60 * 1000;
      const oldId = randomUUID();
      const recentId = randomUUID();
      await db.insert(activityLogs).values([
        { id: oldId, username: 'retention', action: 'retention.old', createdAt: new Date(now.getTime() - 200 * day) },
        { id: recentId, username: 'retention', action: 'retention.recent', createdAt: new Date(now.getTime() - 10 * day) },
      ]);

      const deleted = await pruneActivityLogs(now, 180);

      expect(deleted).toBeGreaterThanOrEqual(1);
      const left = await db.select({ id: activityLogs.id }).from(activityLogs).where(eq(activityLogs.username, 'retention'));
      expect(left.map((row) => row.id)).toEqual([recentId]);
      expect(await db.$count(activityLogs, and(eq(activityLogs.action, 'retention.old')))).toBe(0);
      expect(await db.$count(activityLogs, lt(activityLogs.createdAt, new Date(now.getTime() - 180 * day)))).toBe(0);
    });
  });
});
