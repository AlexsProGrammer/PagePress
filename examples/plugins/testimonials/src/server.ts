// A block and a table: quotes are added on the plugin's admin page and shown by the block.
// Other plugins can change the text of a quote through the filter `testimonials.quote`

import type { createElement } from 'react';
import type { z as Zod } from 'zod';
import type * as Sqlite from 'drizzle-orm/sqlite-core';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { Plugin } from '@pagepress/plugin-sdk';
import { testimonialsBlock } from './block.js';

declare module '@pagepress/plugin-sdk' {
  interface FilterMap {
    'testimonials.quote': { value: string; ctx: { name: string } };
  }
}

export default {
  setup(pp) {
    const react = pp.libs.react as { createElement: typeof createElement };
    const z = pp.libs.z as typeof Zod;
    const sqlite = pp.libs.sqlite as typeof Sqlite;
    const { desc, eq } = pp.libs.drizzle as typeof Drizzle;
    const db = pp.db.orm as LibSQLDatabase;

    const quotes = sqlite.sqliteTable(pp.db.table('quotes'), {
      id: sqlite.integer('id').primaryKey({ autoIncrement: true }),
      name: sqlite.text('name').notNull(),
      quote: sqlite.text('quote').notNull(),
    });
    const newest = (limit: number) => db.select().from(quotes).orderBy(desc(quotes.id)).limit(limit);

    pp.hooks.define('testimonials.quote', { kind: 'filter', description: 'The text of a quote before it is shown', data: 'value: text; ctx: name' });
    pp.permissions.add([{ name: 'manage', label: 'Manage testimonials' }]);

    pp.blocks.register(testimonialsBlock(react.createElement, z, async (limit) => Promise.all(
      (await newest(limit)).map(async (row) => ({
        ...row, quote: await pp.filters.apply('testimonials.quote', row.quote, { name: row.name }),
      })),
    )));

    pp.routes.add({ method: 'GET', path: '/quotes', permission: 'manage', handler: () => newest(100) });
    pp.routes.add({
      method: 'POST', path: '/quotes', permission: 'manage',
      body: z.strictObject({ name: z.string().trim().min(1).max(80), quote: z.string().trim().min(1).max(500) }),
      handler: async ({ body }) => { await db.insert(quotes).values(body as { name: string; quote: string }); },
    });
    pp.routes.add({
      method: 'DELETE', path: '/quotes/:id', permission: 'manage',
      handler: async ({ params }) => { await db.delete(quotes).where(eq(quotes.id, Number(params.id))); },
    });
  },
} satisfies Plugin;
