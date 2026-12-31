# Writing a plugin

A plugin runs **inside the server with full rights**. It can read and change all data, files and accounts. There is no sandbox.

## Five minutes

PagePress packages are not on npm yet, so plugins are written inside a PagePress checkout, in `plugins/`:

```sh
pnpm install && pnpm build
node packages/create-pagepress-plugin/bin/create.js "My plugin"
mkdir -p plugins && mv my-plugin plugins/
pnpm install
pnpm --filter ./plugins/my-plugin test
pnpm dev                                  # PagePress, in one terminal
pnpm --filter ./plugins/my-plugin dev     # the plugin, in another
```

`dev` builds the plugin, links its folder into `apps/api/data/plugins/` and builds again on every change. Activate it once in the admin under **Plugins**. New migration files run when you deactivate and activate it.

You get a block, a settings page, a hook and a test. Once the generator is published, `pnpm create pagepress-plugin` will do the same.

## The folder

```
plugin.json        id, name, version, requires, permissions, icon, provides
src/server.ts      becomes dist/server.js
src/admin.tsx      becomes dist/admin.js (optional)
src/client.css     becomes dist/client.css, loaded in the admin and on public pages (optional)
migrations/        SQL files (optional)
CHANGELOG.md       shown before an update
```

`provides` says what the plugin brings (`blocks`, `adminPages`, `hooks`). The admin shows it before any code of the plugin runs, so keep it true.

## Rules

- `server.ts` cannot import packages of the server: take `react`, `z`, `drizzle` and `sqlite` from `pp.libs`, and import only types. Other npm packages are bundled into `dist/server.js`.
- `admin.tsx` imports `react`, `zod` and `@pagepress/plugin-sdk/admin` normally. The admin provides them; they are not bundled.
- Escape everything a person typed before you write it into HTML.

More: [background jobs and email](jobs-email.md).

## Testing

```ts
import { createTestSite } from 'api/testing';

const site = await createTestSite({ plugins: [folderOfTheBuiltPlugin] });
await site.publishBlock('/demo', 'my-plugin/hello', { text: 'Hi' });
expect(await site.visit('/demo')).toContain('Hi');
await site.request('GET', '/x/my-plugin/items');   // as a super admin
await site.close();
```

One site per test file. `examples/plugins/` has three plugins: **announcement-bar** (hook and settings), **testimonials** (block, table and admin page) and **reading-time** (a filter on another plugin).

More: [blocks](blocks.md), [hooks](hooks.md), [database](database.md), [content and templates](content.md), [admin pages](admin-pages.md), [using other plugins](other-plugins.md), [publishing](publishing.md).

## Routes, cookies, secrets and pages

A handler gets `can(permission)`, `header(name)`, `cookie(name)` and `setCookie(name, value, maxAge)` (HttpOnly, only your plugin's). A route with `rawBody: true` also gets the body as it was sent, to check the signature of a webhook. A `public` route that is called very often can set `quiet: true` to stay out of the activity log. A route with `api: true` is also offered in the public API at `/api/v1/x/<id>/…`, to API keys that have its permission; there is no session, member or cookie there. Store secrets with `pp.secrets.encrypt`, and create pages your plugin needs with `pp.pages.ensure({ slug, title, contentJson })`.

The shop's hooks `shop.payment.providers` and `shop.shipping.methods` let a plugin add ways of paying and shipping; `shop.order.beforeCreate` can stop an order by throwing `HookAbort`.
