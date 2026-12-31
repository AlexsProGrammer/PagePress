# Database and settings

## Tables

Put SQL files into `migrations/`. They run in name order, each once, in a transaction. Every table starts with `plg_<id>_`.

```sql
CREATE TABLE plg_reviews_items (id integer PRIMARY KEY AUTOINCREMENT, title text NOT NULL);
```

Query them with Drizzle: `pp.db.orm` is the database, `pp.db.table('items')` the full name, `pp.libs.sqlite` and `pp.libs.drizzle` the builders. Use `db.batch()`, never `db.transaction()`.

A backup is made before a plugin is activated or updated, and restored when that fails. Deactivating keeps all data. Removing asks whether to delete the tables and settings.

## Settings

```ts
pp.settings.define(z.object({
  heading: z.string().default('Welcome').meta({ title: 'Heading', description: 'Shown first' }),
  color: z.string().default('#000000').meta({ control: 'color' }),
}));
const { heading } = await pp.settings.get();
```

The settings page is made from this schema: text, switch (boolean), number, select (enum), list (array of strings), and with `.meta({ control })` also `color`, `image`, `link` and `richtext`. Other types get no control and keep their value. Give every field a default.
