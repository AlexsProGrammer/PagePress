# Using other plugins

Name what you need in `plugin.json`. Plugins are loaded in this order, and one that is needed cannot be deactivated.

```json
{ "requires": { "plugins": { "shop": "^1.0.0" } } }
```

Two ways to work together:

- **Services:** `pp.services.provide({ findProduct })` in one plugin, `pp.services.get('shop')` in another. It is `undefined` when that plugin is not active.
- **Hooks:** the other plugin defines a filter and applies it, yours listens. See `examples/plugins/reading-time`.
