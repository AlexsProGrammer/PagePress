// Upgrading and creating databases. Every test uses its own database file.

import { describe, it, expect, afterEach } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { scriptInputSchema } from '@pagepress/types';
import { validateTree } from '../lib/content-tree.js';
import { MIGRATIONS_DIR, MigrationError, migrateDatabase } from '../lib/migrate.js';
import { renderContentJSON } from '../lib/renderer.js';
import * as schema from '../lib/schema.js';
import { getDefaultHomePageContent, seedDatabase } from '../lib/seed.js';

const FIXTURE = readFileSync(new URL('./fixtures/v0.0.19.sql', import.meta.url), 'utf8');

const open: Array<{ client: Client; dir: string }> = [];

afterEach(() => {
  for (const { client, dir } of open.splice(0)) {
    client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

async function createDatabase(sql?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'pagepress-migrate-'));
  const databaseFile = join(dir, 'test.db');
  const client = createClient({ url: `file:${databaseFile}` });
  open.push({ client, dir });
  await client.execute('PRAGMA journal_mode=WAL');
  if (sql) await client.executeMultiple(sql);

  return {
    client,
    dir,
    databaseFile,
    migrate: (migrationsDir?: string) => migrateDatabase(client, { databaseFile, migrationsDir }),
    seed: () => seedDatabase(drizzle(client, { schema })),
    backups: () => (existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')).sort() : []),
  };
}

async function tableNames(client: Client): Promise<string[]> {
  const result = await client.execute(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name <> '__drizzle_migrations' ORDER BY name`,
  );
  return result.rows.map((row) => String(row.name));
}

async function readColumns(client: Client): Promise<Record<string, string[]>> {
  const columns: Record<string, string[]> = {};
  for (const table of await tableNames(client)) {
    columns[table] = (await client.execute(`SELECT * FROM ${table} LIMIT 0`)).columns;
  }
  return columns;
}

/** All rows, comparable regardless of column and row order */
async function readData(client: Client, only?: Record<string, string[]>) {
  const data: Record<string, string[]> = {};
  for (const [table, columns] of Object.entries(only ?? (await readColumns(client)))) {
    const { rows } = await client.execute(`SELECT * FROM ${table}`);
    const sorted = [...columns].sort();
    data[table] = rows.map((row) => JSON.stringify(sorted.map((column) => [column, row[column]]))).sort();
  }
  return data;
}

async function readSchema(client: Client) {
  const result = await client.execute('SELECT type, name, sql FROM sqlite_master ORDER BY type, name');
  return result.rows.map((row) => ({ type: row.type, name: row.name, sql: row.sql }));
}

describe('upgrading a database from 0.0.19', () => {
  it('keeps every row and its content', async () => {
    const db = await createDatabase(FIXTURE);
    const before = await readData(db.client);
    expect(before.pages).toHaveLength(3);
    expect(before.sessions).toHaveLength(1);
    expect(before.page_settings).toHaveLength(1);

    const columns = await readColumns(db.client);
    // The templates chosen per page are now rules of the templates, which the last test checks
    const dropped = ['header_template_id', 'footer_template_id'];
    columns.pages = columns.pages!.filter((column) => !dropped.includes(column));

    const result = await db.migrate();

    expect(result.applied).toEqual([
      '0000_baseline', '0001_restrict_user_content', '0002_drafts_and_revisions', '0003_end_unhashed_sessions', '0004_decode_site_title',
      '0005_global_element_drafts', '0006_style_classes', '0007_media_library', '0008_page_paths_redirects', '0009_trash_and_last_login', '0010_plugins', '0011_scripts', '0012_round_sunspot',
      '0013_modern_colleen_wing', '0014_query_loop_templates', '0015_drop_template_ids', '0016_opposite_rhino', '0017_fresh_terrax', '0018_greedy_wild_child', '0019_superb_darkstar', '0020_long_otto_octavius',
    ]);
    // Columns added since 0.0.19 are new, so only the old ones are compared.
    // Sessions end once, because their IDs are now stored hashed
    // Roles that could read or write pages get the same rights for the content type `post`
    const withoutContent = (rows: string[]) => rows.map((row) => row.replace(/,?\\*"content\.post\.\w+\\*":true/g, ''));
    const after = await readData(db.client, columns);
    const pagesBefore = before.pages!.map((row) => JSON.stringify((JSON.parse(row) as Array<[string, unknown]>)
      .filter(([column]) => !dropped.includes(column)))).sort();
    expect({ ...after, roles: withoutContent(after.roles!) }).toEqual({ ...before, pages: pagesBefore, sessions: [] });
    expect((await db.client.execute('PRAGMA foreign_key_check')).rows).toEqual([]);
    expect((await db.client.execute('PRAGMA foreign_keys')).rows[0]?.foreign_keys).toBe(1);
  });

  it('moves the site-wide head and footer code into scripts', async () => {
    const db = await createDatabase(FIXTURE);
    const code = '<script>window.moved = "a\\b";</script>\n<meta name="verify" content="1">';
    await db.client.execute("DELETE FROM site_settings WHERE key IN ('customHeadCode', 'customFooterCode')");
    await db.client.execute({
      sql: "INSERT INTO site_settings (key, value, updated_at) VALUES ('customHeadCode', ?, unixepoch()), ('customFooterCode', ?, unixepoch())",
      args: [JSON.stringify(code), JSON.stringify('  \n')],
    });
    await db.migrate();

    const rows = (await db.client.execute('SELECT name, type, position, enabled, code FROM scripts')).rows;
    // Empty code makes no script
    expect(rows.map((r) => [r.name, r.type, r.position, r.enabled, r.code])).toEqual([['Site head code', 'html', 'head', 1, code]]);
    const revisions = (await db.client.execute('SELECT data FROM script_revisions')).rows;
    expect(scriptInputSchema.parse(JSON.parse(String(revisions[0]!.data))).code).toBe(code);
    expect((await db.client.execute("SELECT count(*) AS n FROM site_settings WHERE key IN ('customHeadCode', 'customFooterCode')")).rows[0]?.n).toBe(0);
  });

  it('dates what is live and keeps it as a first revision', async () => {
    const db = await createDatabase(FIXTURE);
    await db.migrate();

    const live = await db.client.execute('SELECT id, content_json, updated_at, published_at, draft_json, version FROM pages WHERE published = 1');
    expect(live.rows.length).toBeGreaterThan(0);
    for (const page of live.rows) {
      expect(page.published_at).toBe(page.updated_at);
      expect(page.draft_json).toBeNull();
      expect(page.version).toBe(1);
      const revisions = await db.client.execute({ sql: 'SELECT kind, content_json FROM page_revisions WHERE page_id = ?', args: [page.id!] });
      expect(revisions.rows.map((r) => [r.kind, r.content_json])).toEqual(page.content_json === null ? [] : [['publish', page.content_json]]);
    }
  });

  it('gives every existing page and post its address, and no template one', async () => {
    const db = await createDatabase(FIXTURE);
    await db.migrate();
    const rows = (await db.client.execute('SELECT slug, type, path FROM pages')).rows;

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      // Templates have no address of their own
      const expected = row.type === 'template' ? null : row.type === 'post' ? `/blog/${row.slug}` : `/${row.slug}`;
      expect(row.path).toBe(expected);
    }
    expect((await db.client.execute('SELECT count(*) AS n FROM redirects')).rows[0]?.n).toBe(0);
  });

  it('moves posts into the content type with their IDs, addresses, dates, settings and history', async () => {
    const db = await createDatabase(FIXTURE);
    await db.client.execute(`INSERT INTO pages (id, title, slug, content_json, published, type, author_id, created_at, updated_at)
      VALUES ('old-post', 'Old news', 'old-news', '{"ROOT":{"type":"div"}}', 1, 'post', 'user-owner', 1700000000, 1700000001)`);
    await db.client.execute(`INSERT INTO page_settings (page_id, settings, updated_at) VALUES ('old-post', '{"seo":{"noIndex":true}}', unixepoch())`);
    await db.migrate();

    const [post] = (await db.client.execute("SELECT * FROM entries WHERE id = 'old-post'")).rows;
    expect(post).toMatchObject({
      type_id: 'ct_post', title: 'Old news', slug: 'old-news', path: '/blog/old-news', published: 1,
      content_json: '{"ROOT":{"type":"div"}}', settings: '{"seo":{"noIndex":true}}', created_at: 1700000000, published_at: 1700000001,
    });
    expect((await db.client.execute("SELECT kind FROM entry_revisions WHERE entry_id = 'old-post'")).rows).toHaveLength(1);
    for (const table of ['pages WHERE id', 'page_revisions WHERE page_id', 'page_settings WHERE page_id']) {
      expect((await db.client.execute(`SELECT * FROM ${table} = 'old-post'`)).rows).toEqual([]);
    }
  });

  it('turns the header and footer of pages, entries and types into rules of the templates', async () => {
    const db = await createDatabase(FIXTURE);
    // The state before templates had rules
    const older = join(db.dir, 'older');
    cpSync(MIGRATIONS_DIR, older, { recursive: true });
    const journal = JSON.parse(readFileSync(join(older, 'meta', '_journal.json'), 'utf8')) as { entries: Array<{ tag: string }> };
    journal.entries = journal.entries.filter((entry) => entry.tag < '0014');
    writeFileSync(join(older, 'meta', '_journal.json'), JSON.stringify(journal));
    await db.migrate(older);

    await db.client.executeMultiple(`
      DELETE FROM pages WHERE type = 'template';
      UPDATE pages SET header_template_id = NULL, footer_template_id = NULL;
      INSERT INTO pages (id, title, slug, content_json, published, type, template_type, author_id) VALUES
        ('site', 'Site header', 'site-h', '{"ROOT":{}}', 1, 'template', 'header', 'user-owner'),
        ('own', 'Own header', 'own-h', '{"ROOT":{}}', 0, 'template', 'custom', 'user-owner'),
        ('both', 'Both', 'both', '{"ROOT":{}}', 1, 'template', 'custom', 'user-owner');
      UPDATE pages SET header_template_id = 'own' WHERE id = 'page-about';
      UPDATE pages SET header_template_id = 'site', footer_template_id = 'gone' WHERE slug = 'home';
      UPDATE content_types SET settings = json_set(settings, '$.headerTemplateId', 'both', '$.footerTemplateId', 'both') WHERE slug = 'post';
    `);
    await db.migrate();

    const rows = (await db.client.execute("SELECT id, template_type, published, conditions FROM pages WHERE type = 'template' ORDER BY id")).rows;
    const byId = Object.fromEntries(rows.map((row) => [String(row.id), {
      type: row.template_type, published: row.published, rules: JSON.parse(String(row.conditions)) as { include: unknown[] },
    }]));
    const home = String((await db.client.execute("SELECT id FROM pages WHERE slug = 'home'")).rows[0]!.id);
    expect(byId.own).toMatchObject({ type: 'header', published: 1, rules: { include: [{ kind: 'entries', ids: ['page-about'] }] } });
    expect(byId.site).toMatchObject({ type: 'header', rules: { include: [{ kind: 'site' }, { kind: 'entries', ids: [home] }] } });
    expect(byId.both).toMatchObject({ type: 'header', rules: { include: [{ kind: 'type', type: 'post' }] } });
    expect(byId['both-footer']).toMatchObject({ type: 'footer', rules: { include: [{ kind: 'type', type: 'post' }] } });
    const [post] = (await db.client.execute("SELECT settings FROM content_types WHERE slug = 'post'")).rows;
    expect(String(post!.settings)).not.toContain('TemplateId');
  });

  it('backs up the database as it was before', async () => {
    const db = await createDatabase(FIXTURE);
    const before = await readData(db.client);
    const schemaBefore = await readSchema(db.client);

    const { backupFile } = await db.migrate();

    const backup = createClient({ url: `file:${backupFile}` });
    try {
      expect(await readData(backup)).toEqual(before);
      expect(await readSchema(backup)).toEqual(schemaBefore);
    } finally {
      backup.close();
    }
  });

  it('ends up with the same schema as an empty database', async () => {
    const upgraded = await createDatabase(FIXTURE);
    const empty = await createDatabase();
    await upgraded.migrate();
    await empty.migrate();

    expect(await readSchema(upgraded.client)).toEqual(await readSchema(empty.client));
    expect(empty.backups()).toEqual([]);
  });

  it('changes nothing on the second start', async () => {
    const db = await createDatabase(FIXTURE);
    await db.migrate();
    await db.seed();
    const data = await readData(db.client);
    const structure = await readSchema(db.client);

    await new Promise((done) => setTimeout(done, 1100)); // timestamps are in seconds
    expect(await db.migrate()).toEqual({ applied: [] });
    await db.seed();

    expect(await readData(db.client)).toEqual(data);
    expect(await readSchema(db.client)).toEqual(structure);
    expect(db.backups()).toHaveLength(1);
  });

  it.each(['pages', 'media', 'section_templates', 'global_elements'])(
    'refuses to delete a user who still owns %s',
    async (table) => {
      const db = await createDatabase(FIXTURE);
      await db.migrate();
      const column = { pages: 'author_id', media: 'uploaded_by' }[table] ?? 'created_by';
      // Leave the user with nothing but this one kind of content
      for (const other of ['pages', 'media', 'section_templates', 'global_elements'].filter((t) => t !== table)) {
        await db.client.execute(`DELETE FROM ${other}`);
      }
      const owner = (await db.client.execute(`SELECT ${column} AS id FROM ${table} LIMIT 1`)).rows[0]!.id!;

      await expect(
        db.client.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [owner] }),
      ).rejects.toThrow(/FOREIGN KEY/);
    },
  );

  it('stops without deleting anything when the invites table is broken', async () => {
    const db = await createDatabase(FIXTURE);
    await db.client.executeMultiple(`DROP TABLE invites; CREATE TABLE invites (id TEXT); INSERT INTO invites VALUES ('keep')`);

    await expect(db.migrate()).rejects.toThrow(/0000_baseline.*"invites" table has no "token" column.*backup/s);
    expect((await db.client.execute('SELECT id FROM invites')).rows[0]?.id).toBe('keep');
  });

  it('stops instead of dropping a column it does not know', async () => {
    const db = await createDatabase(FIXTURE);
    await db.client.execute(`ALTER TABLE pages ADD COLUMN notes TEXT DEFAULT 'mine'`);

    await expect(db.migrate()).rejects.toThrow(/column pages\.notes is unknown/);
    expect((await db.client.execute('SELECT notes FROM pages LIMIT 1')).rows[0]?.notes).toBe('mine');
  });
});

describe('a failing migration', () => {
  /** The real migrations plus one that fails after its first statement */
  function brokenMigrations(dir: string): string {
    const target = join(dir, 'migrations');
    cpSync(MIGRATIONS_DIR, target, { recursive: true });
    const journalFile = join(target, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8'));
    journal.entries.push({ ...journal.entries.at(-1), idx: 99, tag: '0099_broken', when: Date.now() + 1000 });
    writeFileSync(journalFile, JSON.stringify(journal));
    writeFileSync(join(target, '0099_broken.sql'), 'DELETE FROM pages;--> statement-breakpoint\nSELECT * FROM nowhere;');
    return target;
  }

  it('is rolled back and reported with its name and the backup', async () => {
    const db = await createDatabase(FIXTURE);
    await db.migrate();
    const data = await readData(db.client);

    const error = await db.migrate(brokenMigrations(db.dir)).catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(MigrationError);
    const { migration, backupFile, message } = error as MigrationError;
    expect(migration).toBe('0099_broken');
    expect(message).toContain('0099_broken');
    expect(message).toContain(backupFile);
    expect(existsSync(backupFile!)).toBe(true);
    expect(await readData(db.client)).toEqual(data);
    expect((await db.client.execute('PRAGMA foreign_keys')).rows[0]?.foreign_keys).toBe(1);
  });

  it('does not fill the disk or lose older backups when the server keeps restarting', async () => {
    const db = await createDatabase(FIXTURE);
    await db.migrate();
    const migrations = brokenMigrations(db.dir);

    for (let start = 0; start < 8; start++) await expect(db.migrate(migrations)).rejects.toThrow();

    const backups = db.backups();
    expect(backups.filter((name) => name.endsWith('0099_broken.db'))).toHaveLength(2);
    expect(backups.filter((name) => name.endsWith('0000_baseline.db'))).toHaveLength(1);
  });
});

it('keeps the last 5 backups', async () => {
  const db = await createDatabase(FIXTURE);
  const old = ['1', '2', '3', '4', '5', '6'].map((n) => `pagepress-2020-01-0${n}T00-00-00-000Z-before-old${n}.db`);
  await db.migrate();
  for (const name of old) writeFileSync(join(db.dir, 'backups', name), '');
  // One more migration, so that there is a reason to back up again
  const migrations = join(db.dir, 'migrations');
  cpSync(MIGRATIONS_DIR, migrations, { recursive: true });
  const journalFile = join(migrations, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalFile, 'utf8'));
  journal.entries.push({ ...journal.entries.at(-1), idx: 99, tag: '0099_next', when: Date.now() + 1000 });
  writeFileSync(journalFile, JSON.stringify(journal));
  writeFileSync(join(migrations, '0099_next.sql'), 'SELECT 1;');

  await db.migrate(migrations);

  const backups = db.backups();
  expect(backups).toHaveLength(5);
  expect(backups).not.toContain(old[0]);
  expect(backups).toContain(old[5]);
});

it('creates a homepage the builder and the renderer understand', () => {
  const content = getDefaultHomePageContent();

  expect(validateTree(content)).toEqual([]);
  const { html, css } = renderContentJSON(content);
  expect(html).toContain('<h1');
  expect(html).toContain('Welcome to PagePress');
  expect(css).toContain('font-size: 48px');
});
