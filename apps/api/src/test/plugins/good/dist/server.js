// A plugin that uses most of `pp`
export default {
  setup(pp) {
    const { z, sqlite, react } = pp.libs;
    const items = sqlite.sqliteTable(pp.db.table('items'), {
      id: sqlite.integer('id').primaryKey({ autoIncrement: true }),
      title: sqlite.text('title').notNull(),
    });
    pp.permissions.add([{ name: 'manage', label: 'Manage items' }]);
    pp.settings.define(z.object({ greeting: z.string().default('Hello') }));
    pp.services.provide({ hello: () => 'from good' });
    pp.filters.on('page.head', (html) => `${html}<meta name="plugin" content="good">`);
    pp.blocks.register({
      name: 'good/badge', version: 1, label: 'Badge', icon: 'star', category: 'basic',
      palette: { id: 'good-badge', description: 'A badge' },
      defaults: {}, schema: z.object({}), controls: {}, accepts: false, css: () => ({ root: {} }),
      View: ({ attrs }) => react.createElement('span', attrs, 'Badge of the plugin'),
    });
    pp.routes.add({ method: 'GET', path: '/items', permission: 'manage', api: true, handler: () => pp.db.orm.select().from(items) });
    pp.routes.add({
      method: 'POST', path: '/items', permission: 'manage', body: z.strictObject({ title: z.string().min(1) }),
      handler: async ({ body }) => { await pp.db.orm.insert(items).values(body); },
    });
    pp.routes.add({ method: 'GET', path: '/ping/:word', public: true, handler: ({ params }) => params.word });
    pp.routes.add({ method: 'GET', path: '/boom', public: true, handler: () => { throw new Error('boom'); } });
  },
};
