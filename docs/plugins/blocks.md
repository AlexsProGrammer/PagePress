# Blocks

A block is one definition, used twice: the server renders its `View` on public pages, the admin shows it in the builder. Write it in one file and register it in both parts (see `examples/plugins/testimonials/src/block.ts`).

```ts
pp.blocks.register(definition);   // in server.ts and in admin.tsx
```

- `name` starts with the ID of the plugin: `shop/product-list`.
- `schema` checks stored props one by one. Never give a field a default in it; use `defaults`.
- `controls` make the settings in the inspector.
- `View` puts `attrs` on its element and shows `overlay` first. It must not use `window`.
- `load(props, ctx)` runs on the server only and its result is `data` of the View. The builder has no `data`, so show a placeholder.
- When a plugin is deactivated, pages keep the data of its blocks.

The builder can get more: `pp.admin.addInspectorSection({ id, title, blocks, component })` and `pp.admin.addBuilderPanel({ id, label, icon, component })`.
