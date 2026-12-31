// PagePress v0.0.26 - 2026-12-30
// Repairs damaged element trees in the database, and moves element settings that older
// versions stored under "elementMetadata" to "metadata".
//
//   pnpm --filter api repair-pages             dry run: only print what would change
//   pnpm --filter api repair-pages --write     save the old content to a JSON file, then repair
//
//   --follow-theme   also remove block settings that equal an old default, such as black
//                    text, so that the theme applies to them
//
// DATABASE_URL selects the database, as for the server.

import { existsSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { eq, sql } from 'drizzle-orm';
import { followThemeDefaults, migrateContentMetadata } from '@pagepress/types';
import { env } from '../lib/env.js';
import { repairTree, validateTree } from '../lib/content-tree.js';

type Table = 'pages' | 'page_drafts' | 'section_templates' | 'global_elements' | 'entries' | 'entry_drafts';

interface Row {
  table: Table;
  id: string;
  name: string;
  content: Record<string, unknown> | null;
}

interface Finding {
  table: Table;
  id: string;
  name: string;
  changes: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface RepairReport {
  checked: number;
  repairable: Finding[];
  /** Damaged, but there is nothing to repair from */
  broken: Array<{ table: Table; id: string; name: string; problems: string[] }>;
  backupFile?: string;
}

export async function repairPages(
  { write = false, followTheme = false }: { write?: boolean; followTheme?: boolean } = {},
): Promise<RepairReport> {
  // lib/db.ts creates what is missing when imported, so it is loaded late
  const { db, pages, sectionTemplates, globalElements, entries } = await import('../lib/db.js');

  // An older database may not have every table yet. The script does not migrate
  const existing = new Set(
    (await db.all<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((row) => row.name),
  );
  const read = async (table: Table, query: () => Promise<Array<Omit<Row, 'table'>>>): Promise<Row[]> =>
    existing.has(table) ? (await query()).map((row) => ({ ...row, table })) : [];

  const hasDrafts = existing.has('pages')
    && (await db.all<{ name: string }>(sql`SELECT name FROM pragma_table_info('pages')`)).some((c) => c.name === 'draft_json');

  const rows = [
    ...(await read('pages', () =>
      db.select({ id: pages.id, name: pages.title, content: pages.contentJson }).from(pages))),
    ...(hasDrafts
      ? (await db.select({ id: pages.id, name: pages.title, content: pages.draftJson }).from(pages))
        .map((row) => ({ ...row, table: 'page_drafts' as const }))
      : []),
    ...(await read('section_templates', () =>
      db.select({ id: sectionTemplates.id, name: sectionTemplates.name, content: sectionTemplates.contentJson }).from(sectionTemplates))),
    ...(await read('global_elements', () =>
      db.select({ id: globalElements.id, name: globalElements.title, content: globalElements.contentJson }).from(globalElements))),
    // Only entries of types with a builder have content
    ...(await read('entries', () =>
      db.select({ id: entries.id, name: entries.title, content: entries.contentJson }).from(entries))),
    ...(existing.has('entries')
      ? (await db.select({ id: entries.id, name: entries.title, content: entries.draftJson }).from(entries))
        .map((row) => ({ ...row, table: 'entry_drafts' as const }))
      : []),
  ];

  const report: RepairReport = { checked: rows.length, repairable: [], broken: [] };

  for (const { table, id, name, content } of rows) {
    if (!content) continue;
    const metadata = migrateContentMetadata(content);
    const moved = metadata.changed > 0 ? [`Moved "elementMetadata" of ${metadata.changed} element(s) to "metadata"`] : [];

    // Templates and global elements may be a single element instead of a tree
    const isTree = !['section_templates', 'global_elements'].includes(table) || 'ROOT' in content;
    const problems = isTree ? validateTree(content) : [];
    const themed = followTheme ? followThemeDefaults(metadata.content) : { content: metadata.content, changed: 0 };
    if (themed.changed > 0) moved.push(`Removed old default settings of ${themed.changed} element(s), which now follow the theme`);
    if (problems.length === 0 && moved.length === 0) continue;

    const repaired = problems.length > 0 ? repairTree(themed.content) : { content: themed.content, changes: [] };
    const after = repaired.content;
    const changes = [...repaired.changes, ...moved];
    const left = isTree ? validateTree(after) : [];
    if (changes.length > 0 && left.length === 0) {
      report.repairable.push({ table, id, name, changes, before: content, after });
    } else {
      report.broken.push({ table, id, name, problems: left });
    }
  }

  if (!write || report.repairable.length === 0) return report;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = resolve(join(dirname(env.DATABASE_URL.replace('file:', '')), `repair-backup-${stamp}.json`));
  writeFileSync(
    backupFile,
    JSON.stringify(report.repairable.map(({ table, id, name, before }) => ({ table, id, name, contentJson: before })), null, 2),
    { flag: 'wx' },
  );
  report.backupFile = backupFile;

  const tables = { pages, section_templates: sectionTemplates, global_elements: globalElements, entries };
  for (const { table, id, after } of report.repairable) {
    if (table === 'page_drafts') {
      // A new version, so that an open builder does not overwrite the repair
      await db.update(pages).set({ draftJson: after, version: sql`${pages.version} + 1` }).where(eq(pages.id, id));
      continue;
    }
    if (table === 'entry_drafts') {
      await db.update(entries).set({ draftJson: after, version: sql`${entries.version} + 1` }).where(eq(entries.id, id));
      continue;
    }
    const target = tables[table];
    await db.update(target).set({ contentJson: after, updatedAt: new Date() }).where(eq(target.id, id));
  }

  return report;
}

async function main(args: string[]): Promise<void> {
  const unknown = args.filter((arg) => !['--write', '--dry-run', '--follow-theme'].includes(arg));
  if (unknown.length > 0 || (args.includes('--write') && args.includes('--dry-run'))) {
    throw new Error('Usage: repair-pages [--dry-run | --write] [--follow-theme]');
  }
  const write = args.includes('--write');

  const databaseFile = resolve(env.DATABASE_URL.replace('file:', ''));
  if (!existsSync(databaseFile)) throw new Error(`No database at ${databaseFile}`);

  const report = await repairPages({ write, followTheme: args.includes('--follow-theme') });

  console.log(`Database: ${databaseFile}`);
  console.log(`Checked ${report.checked} entries, ${report.repairable.length} to repair, ${report.broken.length} beyond repair.`);
  for (const finding of report.repairable) {
    console.log(`\n${finding.table} "${finding.name}" (${finding.id})`);
    finding.changes.forEach((change) => console.log(`  - ${change}`));
  }
  for (const entry of report.broken) {
    console.log(`\nNOT REPAIRED: ${entry.table} "${entry.name}" (${entry.id})`);
    entry.problems.forEach((problem) => console.log(`  - ${problem}`));
  }
  if (report.backupFile) console.log(`\nRepaired. The old content is in ${report.backupFile}`);
  else if (report.repairable.length > 0) console.log('\nDry run, nothing was changed. Use --write to repair.');

  const { closeDatabase } = await import('../lib/db.js');
  closeDatabase();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
