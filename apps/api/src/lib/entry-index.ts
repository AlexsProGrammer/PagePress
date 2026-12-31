// The tables that follow the values of entries: entry_index for filtering and sorting, entry_relations
// for references. They hold the working values, `draftData ?? data`

import { sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { FieldDefinition } from '@pagepress/types';
import { db } from './db.js';
import { entries, entryIndex, entryRelations } from './schema.js';

interface IndexRow {
  field: string;
  text: string | null;
  number: number | null;
  date: string | null;
}

/** The rows of one entry */
export function indexRows(fields: FieldDefinition[], data: Record<string, unknown>): IndexRow[] {
  return fields.flatMap((field) => {
    const value = data[field.key];
    const row = (part: Partial<IndexRow>): IndexRow => ({ field: field.key, text: null, number: null, date: null, ...part });
    const text = (content: string) => (content ? [row({ text: content.slice(0, 500) })] : []);
    switch (field.type) {
      case 'number': return typeof value === 'number' ? [row({ number: value })] : [];
      case 'switch': return [row({ number: value === true ? 1 : 0 })];
      case 'date': return typeof value === 'string' && value ? [row({ date: value })] : [];
      case 'text': case 'longtext': case 'colour': case 'image': case 'file':
        return typeof value === 'string' ? text(value) : [];
      case 'richtext': return typeof value === 'string' ? text(value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()) : [];
      case 'select': return (Array.isArray(value) ? value : [value]).flatMap((one) => (typeof one === 'string' ? text(one) : []));
      case 'link': return text((value as { url?: string } | undefined)?.url ?? '');
      default: return [];
    }
  });
}

/**
 * The statements that bring both tables in line with `data`. With `version`, they only act while the
 * entry still has that version, so they go before the update in its batch. References to entries
 * that do not exist are left out
 */
export function indexStatements(
  fields: FieldDefinition[],
  entryId: string,
  data: Record<string, unknown>,
  version?: number,
): BatchItem<'sqlite'>[] {
  const still = sql`EXISTS (SELECT 1 FROM ${entries} WHERE ${entries.id} = ${entryId}${version === undefined ? sql`` : sql` AND ${entries.version} = ${version}`})`;
  const statements: BatchItem<'sqlite'>[] = [
    db.run(sql`DELETE FROM ${entryIndex} WHERE ${entryIndex.entryId} = ${entryId} AND ${still}`),
    db.run(sql`DELETE FROM ${entryRelations} WHERE ${entryRelations.fromId} = ${entryId} AND ${still}`),
  ];
  for (const row of indexRows(fields, data)) {
    statements.push(db.run(sql`INSERT INTO ${entryIndex} (entry_id, field, text_value, number_value, date_value)
      SELECT ${entryId}, ${row.field}, ${row.text}, ${row.number}, ${row.date} WHERE ${still}`));
  }
  for (const field of fields.filter((one) => one.type === 'relation')) {
    const ids = data[field.key];
    if (!Array.isArray(ids)) continue;
    ids.forEach((target, position) => {
      statements.push(db.run(sql`INSERT OR IGNORE INTO ${entryRelations} (from_id, field, to_id, position)
        SELECT ${entryId}, ${field.key}, id, ${position} FROM ${entries} WHERE ${entries.id} = ${String(target)} AND ${still}`));
    });
  }
  return statements;
}
