// Resets: what each one deletes, from the database and from the disk, what it keeps, and that it is refused
// when the backup cannot be made. The factory reset removes the other users, so it is the last test.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { uploadUrl } from '@pagepress/types';
import { createTestApp, createUser, loginAs, type TestSession } from './helpers.js';
import { db } from '../lib/db.js';
import {
  activityLogs, globalElements, invites, media, mediaFolders, pages, roles, sessions, themeSettings, users,
} from '../lib/schema.js';
import { BACKUP_NAME, currentBackupPaths, restoreBackup, type BackupPaths } from '../lib/backup.js';
import { planReset, runReset } from '../lib/reset.js';
import { createClient } from '@libsql/client';

/** Pages, a template, an image with its file, and a font file. Returns what was added */
async function addContent(authorId: string, paths: BackupPaths) {
  const suffix = randomUUID().slice(0, 8);
  const now = new Date();
  const pageId = randomUUID();
  const templateId = randomUUID();

  await db.insert(pages).values([
    { id: pageId, title: `About ${suffix}`, slug: `about-${suffix}`, contentJson: {}, published: true, type: 'page', authorId, createdAt: now, updatedAt: now, publishedAt: now },
    { id: templateId, title: `Header ${suffix}`, slug: `header-${suffix}`, contentJson: {}, published: true, type: 'template', templateType: 'header', authorId, createdAt: now, updatedAt: now },
  ]);

  const filename = `reset-${suffix}.webp`;
  await fsp.writeFile(path.join(paths.uploadsDir, filename), 'image');
  await db.insert(media).values({
    id: randomUUID(), filename, originalName: 'photo.webp', url: uploadUrl(filename), mimeType: 'image/webp', size: 5, uploadedBy: authorId,
  });
  await db.insert(mediaFolders).values({ id: randomUUID(), name: `Folder ${suffix}` });

  const font = `font-${suffix}.woff2`;
  await fsp.writeFile(path.join(paths.fontsDir, font), 'font');

  return { pageId, templateId, filename, font };
}

/** The rows of the content and account tables, read from the file with a new connection, in a stable order */
const SNAPSHOT_TABLES = ['users', 'roles', 'pages', 'media', 'media_folders', 'theme_settings', 'site_settings', 'redirects', 'global_elements', 'section_templates', 'style_classes', 'invites'];

async function contentSnapshot(file: string): Promise<Record<string, string[]>> {
  const client = createClient({ url: `file:${file}` });
  try {
    const snapshot: Record<string, string[]> = {};
    for (const table of SNAPSHOT_TABLES) {
      const result = await client.execute(`SELECT * FROM ${table}`);
      snapshot[table] = result.rows.map((row) => JSON.stringify(row)).sort();
    }
    return snapshot;
  } finally {
    client.close();
  }
}

/** Pages that are not templates */
async function pageRows() {
  return db.select({ id: pages.id, type: pages.type, isHomepage: pages.isHomepage }).from(pages).where(ne(pages.type, 'template'));
}

describe('resets', () => {
  let app: FastifyInstance;
  let owner: TestSession;
  let paths: BackupPaths;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await loginAs(app, 'super_admin');
    paths = currentBackupPaths();
    await fsp.mkdir(paths.uploadsDir, { recursive: true });
    await fsp.mkdir(paths.fontsDir, { recursive: true });
  });

  afterAll(async () => {
    await app.close();
  });

  it('the preview counts what a reset deletes, and changes nothing', async () => {
    const content = await addContent(owner.user.id, paths);
    const before = await db.$count(pages);

    const plan = await planReset('content', owner.user.id, paths);

    const count = (label: string) => plan.items.find((item) => item.label === label)?.count;
    expect(count('Pages and posts')).toBeGreaterThanOrEqual(1);
    expect(count('Templates')).toBeGreaterThanOrEqual(1);
    expect(count('Media entries')).toBeGreaterThanOrEqual(1);
    expect(plan.files).toEqual(expect.arrayContaining([path.join(paths.uploadsDir, content.filename), path.join(paths.fontsDir, content.font)]));
    expect(await db.$count(pages)).toBe(before);
  });

  it('a pages reset deletes pages and posts, keeps templates and media, and makes the homepage again', async () => {
    const content = await addContent(owner.user.id, paths);
    const templatesBefore = await db.$count(pages, eq(pages.type, 'template'));
    const mediaBefore = await db.$count(media);

    const outcome = await runReset('pages', owner.user.id, paths);

    expect(outcome.backup.name).toMatch(BACKUP_NAME);
    expect(fs.existsSync(path.join(paths.backupsDir, outcome.backup.name))).toBe(true);
    const remaining = await pageRows();
    expect(remaining.map((row) => row.id)).not.toContain(content.pageId);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.isHomepage).toBe(true);
    // The new homepage is served at its address
    expect((await app.inject({ method: 'GET', url: '/' })).statusCode).toBe(200);
    expect(await db.$count(pages, eq(pages.type, 'template'))).toBe(templatesBefore);
    expect(await db.$count(media)).toBe(mediaBefore);
    expect(fs.existsSync(path.join(paths.uploadsDir, content.filename))).toBe(true);
  });

  it('a media reset deletes the entries, folders and files, and keeps the pages', async () => {
    const content = await addContent(owner.user.id, paths);
    const pagesBefore = await db.$count(pages);

    await runReset('media', owner.user.id, paths);

    expect(await db.$count(media)).toBe(0);
    expect(await db.$count(mediaFolders)).toBe(0);
    expect(fs.existsSync(path.join(paths.uploadsDir, content.filename))).toBe(false);
    expect(await db.$count(pages)).toBe(pagesBefore);
  });

  it('a content reset removes the content and makes the defaults again, but keeps users and roles', async () => {
    const content = await addContent(owner.user.id, paths);
    const usersBefore = await db.$count(users);
    const rolesBefore = await db.$count(roles);

    await runReset('content', owner.user.id, paths);

    expect(await db.$count(pages, eq(pages.type, 'template'))).toBe(0);
    expect(await db.$count(media)).toBe(0);
    expect(await db.$count(globalElements)).toBe(0);
    expect(fs.existsSync(path.join(paths.uploadsDir, content.filename))).toBe(false);
    expect(fs.existsSync(path.join(paths.fontsDir, content.font))).toBe(false);

    // The defaults: one homepage and the theme
    const remaining = await pageRows();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.isHomepage).toBe(true);
    expect(await db.$count(themeSettings, eq(themeSettings.id, 'default'))).toBe(1);

    expect(await db.$count(users)).toBe(usersBefore);
    expect(await db.$count(roles)).toBe(rolesBefore);
  });

  it('a reset does not start when the backup cannot be made, so nothing is deleted', async () => {
    const content = await addContent(owner.user.id, paths);
    const blocker = path.join(paths.backupsDir, '..', 'blocked-by-file');
    await fsp.writeFile(blocker, 'a file where the backups folder should be');
    const blocked: BackupPaths = { ...paths, backupsDir: path.join(blocker, 'backups') };

    await expect(runReset('content', owner.user.id, blocked)).rejects.toThrow(/nothing was reset/);

    expect(await db.$count(media)).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(paths.uploadsDir, content.filename))).toBe(true);
    expect((await pageRows()).map((row) => row.id)).toContain(content.pageId);
    await fsp.rm(blocker, { force: true });
  });

  it('the route shows the numbers, refuses a wrong site name, and logs a reset that happens', async () => {
    const preview = await app.inject({ method: 'GET', url: '/pp-admin/api/settings/reset/media', cookies: owner.cookies });
    expect(preview.statusCode).toBe(200);
    const { siteTitle, items, keeps } = preview.json().data;
    expect(items.map((item: { label: string }) => item.label)).toEqual(expect.arrayContaining(['Media entries', 'Files']));
    expect(keeps).toContain('Pages and posts');

    await addContent(owner.user.id, paths);
    const mediaBefore = await db.$count(media);

    const wrong = await app.inject({
      method: 'POST', url: '/pp-admin/api/settings/reset/media', cookies: owner.cookies, payload: { confirm: 'not the name' },
    });
    expect(wrong.statusCode).toBe(400);
    expect(await db.$count(media)).toBe(mediaBefore);

    const done = await app.inject({
      method: 'POST', url: '/pp-admin/api/settings/reset/media', cookies: owner.cookies, payload: { confirm: siteTitle },
    });
    expect(done.statusCode).toBe(200);
    expect(done.json().data.backup.path).toMatch(/^backups\/pagepress-.*\.tar$/);
    expect(await db.$count(media)).toBe(0);

    const logged = await db.select().from(activityLogs).where(and(eq(activityLogs.action, 'reset.media'), eq(activityLogs.entityType, 'reset')));
    expect(logged.length).toBeGreaterThanOrEqual(1);
    expect(logged[0]!.details).toEqual(expect.objectContaining({ backup: expect.stringMatching(BACKUP_NAME) }));
  });

  it('only a super admin can preview or start a reset, and an unknown reset is refused', async () => {
    const viewer = await loginAs(app, 'viewer');

    const preview = await app.inject({ method: 'GET', url: '/pp-admin/api/settings/reset/pages', cookies: viewer.cookies });
    expect(preview.statusCode).toBe(403);
    const start = await app.inject({
      method: 'POST', url: '/pp-admin/api/settings/reset/pages', cookies: viewer.cookies, payload: { confirm: 'x' },
    });
    expect(start.statusCode).toBe(403);

    const unknown = await app.inject({
      method: 'POST', url: '/pp-admin/api/settings/reset/everything', cookies: owner.cookies, payload: { confirm: 'x' },
    });
    expect(unknown.statusCode).toBe(400);
  });

  it('a factory reset keeps only the person who does it, and a restore of its backup gives back the same content', async () => {
    await addContent(owner.user.id, paths);
    const other = await createUser('editor');
    expect(await db.$count(users)).toBeGreaterThan(1);
    const before = await contentSnapshot(paths.databaseFile);

    const outcome = await runReset('factory', owner.user.id, paths);

    const remaining = await db.select({ id: users.id }).from(users);
    expect(remaining.map((u) => u.id)).toEqual([owner.user.id]);
    expect(remaining.map((u) => u.id)).not.toContain(other.id);
    expect(await db.$count(sessions, eq(sessions.userId, owner.user.id))).toBeGreaterThanOrEqual(1);
    expect(await db.$count(invites)).toBe(0);
    // The system roles stay, so that the remaining account and new setups work
    expect(await db.$count(roles, eq(roles.isSystem, true))).toBeGreaterThan(0);
    expect(outcome.items.find((item) => item.label === 'Other users')?.count).toBeGreaterThanOrEqual(1);
    expect((await pageRows()).length).toBe(1);

    // The restore replaces the database file, so this must stay the last test of the file
    await restoreBackup(path.join(paths.backupsDir, outcome.backup.name), paths);
    expect(await contentSnapshot(paths.databaseFile)).toEqual(before);
  });
});
