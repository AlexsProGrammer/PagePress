// PagePress v0.0.34 - 2026-12-30
// Loading style classes for the renderer, and counting where a class is applied

import { asc, eq } from 'drizzle-orm';
import type { StyleClass, StyleClassCategory, StyleClassUsage, StyleBag } from '@pagepress/types';
import { db } from './db.js';
import { entries, globalElements, pages, styleClasses, type StyleClassRow } from './schema.js';

/** A row as the API and the renderer have it */
export function toStyleClass(row: StyleClassRow): StyleClass {
  return {
    id: row.id,
    name: row.name,
    label: row.label,
    category: row.category as StyleClassCategory,
    styling: row.styling as StyleBag,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Every class, by name, for the renderer */
export async function loadStyleClasses(): Promise<StyleClass[]> {
  const rows = await db.select().from(styleClasses).orderBy(asc(styleClasses.name));
  return rows.map(toStyleClass);
}

/** The number of applied classes that are `id`, or `name` from before the classes were stored, in one document */
export function countApplied(value: unknown, refs: ReadonlySet<string>): number {
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + countApplied(item, refs), 0);
  if (typeof value !== 'object' || value === null) return 0;

  const record = value as Record<string, unknown>;
  const metadata = (record.props as { metadata?: { appliedClasses?: unknown } } | undefined)?.metadata;
  let count = 0;
  if (Array.isArray(metadata?.appliedClasses)) {
    count += metadata.appliedClasses.filter((ref) => typeof ref === 'string' && refs.has(ref)).length;
  }
  for (const child of Object.values(record)) count += countApplied(child, refs);
  return count;
}

/** Where a class is applied, on pages and in global elements, drafts included */
export async function classUsage(id: string, name: string): Promise<StyleClassUsage> {
  const refs = new Set([id, name]);
  const pageRows = [
    ...await db.select({ id: pages.id, title: pages.title, contentJson: pages.contentJson, draftJson: pages.draftJson }).from(pages),
    ...await db.select({ id: entries.id, title: entries.title, contentJson: entries.contentJson, draftJson: entries.draftJson }).from(entries),
  ];
  const globalRows = await db.select({ id: globalElements.id, name: globalElements.title, contentJson: globalElements.contentJson, draftJson: globalElements.draftJson }).from(globalElements);

  const pageUsage = pageRows
    .map((row) => ({
      id: row.id,
      title: row.title,
      count: countApplied(row.contentJson, refs) + countApplied(row.draftJson, refs),
    }))
    .filter((row) => row.count > 0);
  const globalUsage = globalRows
    .map((row) => ({
      id: row.id,
      name: row.name,
      count: countApplied(row.contentJson, refs) + countApplied(row.draftJson, refs),
    }))
    .filter((row) => row.count > 0);

  const total = [...pageUsage, ...globalUsage].reduce((sum, row) => sum + row.count, 0);
  return { pages: pageUsage, globalElements: globalUsage, total };
}

/** The class with this ID, or undefined */
export async function findStyleClass(id: string): Promise<StyleClass | undefined> {
  const [row] = await db.select().from(styleClasses).where(eq(styleClasses.id, id)).limit(1);
  return row ? toStyleClass(row) : undefined;
}
