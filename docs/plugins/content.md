# Content and templates

A plugin can bring a content type, so that the entry editor, templates, loops, search and categories work for its things.

```ts
pp.content.defineTaxonomy('product-category', 'Product categories');
pp.content.defineType({ slug: 'product', name: 'Products', fields: [/* … */], settings: { basePath: '/products', taxonomies: ['product-category'] } });
```

These work only for types of your own plugin:

| Call | Does |
|---|---|
| `find({ type, ids, terms, sameTermsAs, drafts, search, limit, offset })` | published entries, with `drafts` all of them |
| `get(id)` | one entry, also from the trash |
| `create(user, type, { title, slug, data, published, terms })` | creates it; missing categories are made |
| `update(user, id, { title, data, published, terms })` | changes it and publishes the change, unless it already had unpublished changes |
| `clean(type, data)` | the values as they would be stored |

`pp.templates.ensure({ key, title, kind: 'single' | 'archive', type, contentJson })` creates a published template once. Call it in `activate`. Afterwards it belongs to the user.

## Blocks of an entry

`load(props, ctx)` of a block gets `ctx.item` (the entry of the page, template or loop), `ctx.viewer`, `ctx.query` and `ctx.archive`. Return `personal: true` in the data when it differs between users, so that the page is not cached.

## Cards below the entry form

```ts
pp.admin.addEntryPanel({ id: 'variants', title: 'Variants', type: 'product', component: ({ entryId }) => <Variants id={entryId} /> });
```

The card saves its own data through the routes of the plugin. `MediaField` of the SDK chooses a picture from the library.

## Example

`plugins/shop` uses all of this. `examples/plugins/role-discount` changes its prices through the hook `shop.product.price`.
