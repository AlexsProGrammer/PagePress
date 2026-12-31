# Hooks

An **action** says that something happened. A **filter** gets a value and returns it. A **guard** is a `before…` filter that may stop by throwing an error named `HookAbort`.

```ts
pp.actions.on('page.published', ({ page }) => pp.log.info(page.title));
pp.filters.on('page.bodyEnd', (html) => `${html}<p>Hello</p>`, { priority: 20 });
```

Lower priority runs first. A handler has 5 seconds. A handler that fails is skipped; 10 errors in 5 minutes deactivate the plugin.

All hooks of PagePress are in the [hook reference](hook-reference.md). In the admin, **Plugins → Developer mode** shows who uses which hook, how long the handlers take and the last errors.

## Hooks of your own

```ts
declare module '@pagepress/plugin-sdk' {
  interface FilterMap { 'shop.price': { value: number; ctx: { id: string } } }
}
pp.hooks.define('shop.price', { kind: 'filter', description: 'The price of a product', data: 'value: price; ctx: id' });
const price = await pp.filters.apply('shop.price', 10, { id });
```
