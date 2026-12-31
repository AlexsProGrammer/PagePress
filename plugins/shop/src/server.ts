// The shop: products as a content type, variants and stock in own tables, blocks and templates for
// the site, and the cart, checkout and orders

import type { createElement } from 'react';
import type { z as Zod } from 'zod';
import type { BlockContext, Props } from '@pagepress/blocks';
import type { Plugin, PluginContext } from '@pagepress/plugin-sdk';
import { shopBlocks, type Card, type AccountOrders, type CheckoutData, type FilterData, type ListData } from './blocks.js';
import { createCatalog, priceRange, selectedVariant, type Catalog, type ShownProduct } from './catalog.js';
import { createCsv } from './csv.js';
import { createCheckout } from './checkout.js';
import { checkoutRoutes, keyStore } from './checkout-routes.js';
import { extraRoutes } from './extra-routes.js';
import { createOrders } from './orders.js';
import { cartPage, checkoutPage, withdrawalPage } from './templates.js';
import { bankProvider, stripeProvider } from './payments.js';
import { builtInShipping } from './shipping.js';
import { LANGUAGES, TEXTS } from './texts.js';
import { amountText, decimalsOf, formatMoney } from './money.js';
import { MAX_VARIANTS } from './options.js';
import { settingsSchema, type ShopSettings } from './settings.js';
import { createStore, DELIVERIES, ShopError, type VariantInput } from './store.js';
import { archiveTemplate, singleTemplate } from './templates.js';
import './types.js';

const PAGE_SIZE = 50;

function structuredData(product: ShownProduct, siteUrl: string): string {
  const base = siteUrl.replace(/\/$/, '');
  const absolute = (url: string) => (url.startsWith('/') ? `${base}${url}` : url);
  const url = absolute(product.url);
  const availability = (inStock: boolean) => `https://schema.org/${inStock ? 'InStock' : 'OutOfStock'}`;
  const currency = product.variants[0]!.price.currency;
  const text = (amount: number) => amountText(amount, decimalsOf(currency));
  const amounts = product.variants.map((one) => one.price.amount);
  const offers = product.variants.length === 1
    ? { '@type': 'Offer', price: text(amounts[0]!), priceCurrency: currency, availability: availability(product.variants[0]!.purchasable), url }
    : {
      '@type': 'AggregateOffer', lowPrice: text(Math.min(...amounts)), highPrice: text(Math.max(...amounts)), priceCurrency: currency,
      offerCount: product.variants.length, availability: availability(product.variants.some((one) => one.purchasable)), url,
    };
  const data = {
    '@context': 'https://schema.org', '@type': 'Product', name: product.title, url,
    ...(product.summary && { description: product.summary }),
    ...(product.gallery.length && { image: product.gallery.map(absolute) }),
    ...(product.variants.length === 1 && product.variants[0]!.sku && { sku: product.variants[0]!.sku }),
    offers,
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** What each block needs from the server */
function loader(pp: PluginContext, catalog: Catalog, settings: () => Promise<ShopSettings>, orders: ReturnType<typeof createOrders>) {
  /** The cart and checkout are filled by their script, so that the page stays cacheable */
  /** The shop's texts in the language of the page, where it has them */
  const checkoutData = async (lang?: string): Promise<CheckoutData> => {
    const stored = await settings();
    const page = LANGUAGES.find((one) => one === lang?.split('-')[0]);
    const config = { ...stored, language: page ?? stored.language };
    const texts = TEXTS[config.language];
    return {
      texts, language: config.language, cartPath: config.cartPath, checkoutPath: config.checkoutPath,
      order: config.buttonText || texts.order, legal: config.legalNotice || texts.legal, consent: config.digitalConsent || texts.consent,
      links: ([[config.termsPath, texts.terms], [config.withdrawalPath, texts.withdrawal], [config.withdrawalFormPath, texts.withdraw.title],
        [config.privacyPath, texts.privacy]] as const)
        .flatMap(([href, label]) => (href ? [{ href, label }] : [])),
    };
  };

  const card = (product: ShownProduct): Card => {
    const { text, compare } = priceRange(product);
    return {
      id: product.id, title: product.title, url: product.url, image: product.image, price: text, compare,
      soldOut: !product.variants.some((one) => one.purchasable),
    };
  };

  const accountOrders = async (email: string | undefined): Promise<AccountOrders> => {
    const { language } = await settings();
    const found = email ? await orders.ofEmail(email) : [];
    const addresses = new Set(found.flatMap(({ order }) => [order.shippingAddress, order.billingAddress].flatMap((one) => (
      one ? [[one.street, `${one.zip} ${one.city}`, one.country].join(', ')] : []))));
    return {
      personal: true,
      loggedIn: !!email,
      orders: found.map(({ order, items, documents }) => ({
        id: order.id, number: order.number, status: order.status,
        date: new Date(order.createdAt * 1000).toLocaleDateString(language),
        total: formatMoney({ amount: order.total, currency: order.currency }, language),
        items: items.map((item) => `${item.quantity} × ${item.title}${item.label ? ` (${item.label})` : ''}`),
        invoices: documents.map((one) => ({ id: one.id, label: one.label })),
      })),
      addresses: [...addresses],
    };
  };

  const load = async (name: string, props: Props, ctx: BlockContext): Promise<object | null> => {
    const viewer = ctx.viewer ?? null;
    const query = ctx.query ?? {};
    if (name === 'account') return accountOrders(ctx.member?.email);
    if (name === 'cart' || name === 'mini-cart' || name === 'checkout' || name === 'withdrawal') return checkoutData(ctx.lang);
    if (name === 'product-list') {
      const term = String(props.category || '') || query.term || ctx.archive?.term?.id;
      const found = await catalog.filter(await catalog.all(viewer, term ? [term] : undefined, ctx.lang), query);
      const size = Number(props.perPage) || 12;
      const pages = Math.max(1, Math.ceil(found.length / size));
      const page = Math.min(Math.max(1, Math.floor(Number(query.page)) || 1), pages);
      return { cards: found.slice((page - 1) * size, page * size).map(card), page, pages, query: { ...query } } satisfies ListData;
    }
    if (name === 'product-filter') {
      const all = await catalog.all(viewer, undefined, ctx.lang);
      const categories = new Map(all.flatMap((one) => one.terms.map((term) => [term.slug, term.name] as const)));
      const options = new Map<string, Set<string>>();
      for (const [option, value] of all.flatMap((one) => one.variants.flatMap((variant) => Object.entries(variant.options)))) {
        options.set(option, (options.get(option) ?? new Set()).add(value));
      }
      return {
        categories: [...categories].map(([slug, label]) => ({ slug, name: label })).sort((a, b) => a.name.localeCompare(b.name)),
        options: [...options].map(([option, values]) => ({ name: option, values: [...values] })),
        query: { ...query },
      } satisfies FilterData;
    }

    const item = ctx.item?.type === 'product' ? ctx.item : null;
    if (!item) return null;
    if (name === 'related') return { cards: (await catalog.related(item.id, viewer, Number(props.limit) || 4, ctx.lang)).map(card) };
    let product = await catalog.product(item.id, viewer, ctx.lang);
    // The preview of a product that is not published, for those who are logged in
    if (!product && viewer) {
      const draft = await pp.content.get(item.id);
      if (draft && !draft.trashed) [product = null] = await catalog.shown([draft], viewer, ctx.lang);
    }
    if (!product) return null;
    const config = await settings();
    return {
      product,
      selected: selectedVariant(product, query.variant),
      note: config.pricesIncludeTax ? 'Price includes tax' : 'Price excludes tax',
      cart: await checkoutData(ctx.lang),
    };
  };

  return async (name: string, props: Props, ctx: BlockContext) => {
    const data = await load(name, props, ctx);
    // A hook may give each user another price, so no cache may keep their page
    const personal = !!ctx.viewer && (pp.filters.has('shop.product.price') || pp.filters.has('shop.product.purchasable'));
    return data && { ...data, personal };
  };
}

function routes(pp: PluginContext, store: ReturnType<typeof createStore>, settings: () => Promise<ShopSettings>, keys: ReturnType<typeof keyStore>) {
  const z = pp.libs.z as typeof Zod;
  const csv = createCsv(pp, store, async () => (await settings()).currency);
  const publishPermission = 'content.product.publish';
  const read = 'shop.products.read';
  const write = 'shop.products.write';

  const money = z.number().int().min(0).max(100_000_000_000);
  const size = z.number().int().min(0).max(10_000_000).nullable();
  const imageUrl = z.string().max(2000).refine((value) => value === '' || /^(\/(?!\/)|https?:\/\/)/i.test(value), 'Not a picture address');
  const name = z.string().trim().min(1).max(60);
  const variantSchema = z.strictObject({
    id: z.string().max(100).optional(),
    sku: z.string().trim().max(100).nullable(),
    price: money,
    comparePrice: money.nullable(),
    taxClass: z.string().trim().min(1).max(40),
    weight: size,
    trackStock: z.boolean(),
    options: z.record(name, name),
    image: imageUrl,
    active: z.boolean(),
    shippingClass: z.string().trim().max(40).optional(),
    delivery: z.enum(DELIVERIES).optional(),
  });
  const productSchema = z.strictObject({
    options: z.array(z.strictObject({ name, values: z.array(name).min(1).max(50) })).max(3),
    length: size, width: size, height: size,
    variants: z.array(variantSchema).min(1).max(MAX_VARIANTS),
  });
  const bulkSchema = z.strictObject({
    variants: z.array(z.strictObject({ id: z.string().max(100), price: money.optional(), stock: z.number().int().optional() })).max(500),
    products: z.array(z.strictObject({ id: z.string().max(100), published: z.boolean() })).max(500),
  });
  const stockSchema = z.strictObject({
    mode: z.enum(['add', 'set']),
    quantity: z.number().int().min(-1_000_000_000).max(1_000_000_000),
    reason: z.string().trim().max(200).default('Changed by hand'),
  });

  const productOf = async (id: string) => {
    const entry = await pp.content.get(id);
    if (!entry || entry.trashed) throw Object.assign(new ShopError('Product not found'), { statusCode: 404 });
    await store.ensureVariant(entry.sharedId);
    return entry;
  };
  const view = async (id: string) => ({
    ...await store.productData(id),
    variants: (await store.variantsOf([id])).get(id) ?? [],
    settings: await settings(),
  });

  pp.routes.add({
    method: 'GET', path: '/products', permission: read,
    handler: async ({ query }) => {
      const { page = 1, search } = z.object({ page: z.coerce.number().int().min(1).optional(), search: z.string().max(200).optional() }).parse(query);
      const { items, total } = await pp.content.find({ type: 'product', drafts: true, search, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
      for (const entry of items) await store.ensureVariant(entry.id);
      const variants = await store.variantsOf(items.map((entry) => entry.id));
      return {
        products: items.map((entry) => ({
          id: entry.id, title: entry.title, published: entry.published, variants: variants.get(entry.id) ?? [],
        })),
        page,
        totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
        settings: await settings(),
      };
    },
  });

  pp.routes.add({
    method: 'PUT', path: '/products', permission: write, body: bulkSchema,
    handler: async ({ body, user, can }) => {
      const changes = body as Zod.infer<typeof bulkSchema>;
      if (changes.products.length && !can(publishPermission)) {
        throw Object.assign(new ShopError('Missing permission: content.product.publish'), { statusCode: 403 });
      }
      // All are checked before anything changes
      for (const { id } of changes.variants) if (!await store.variant(id)) throw new ShopError('A variant does not exist any more');
      for (const { id } of changes.products) await productOf(id);
      for (const { id, price, stock } of changes.variants) {
        if (price !== undefined) await store.setPrice(id, price);
        if (stock !== undefined) {
          await store.setTracking(id);
          await store.moveStock(id, { set: stock }, 'Changed in the product table', user!.username);
        }
      }
      for (const { id, published } of changes.products) await pp.content.update(user!, id, { published });
      return { changed: changes.variants.length + changes.products.length };
    },
  });

  pp.routes.add({
    method: 'GET', path: '/products/:id', permission: read,
    handler: async ({ params }) => {
      return view((await productOf(params.id!)).sharedId);
    },
  });

  pp.routes.add({
    method: 'PUT', path: '/products/:id', permission: write, body: productSchema,
    handler: async ({ params, body }) => {
      const { sharedId } = await productOf(params.id!);
      const { variants, ...data } = body as Zod.infer<typeof productSchema>;
      await store.saveVariants(sharedId, variants.map((one): VariantInput => ({ ...one, sku: one.sku || null })), data);
      return view(sharedId);
    },
  });

  pp.routes.add({
    method: 'POST', path: '/variants/:id/stock', permission: write, body: stockSchema,
    handler: async ({ params, body, user }) => {
      const { mode, quantity, reason } = body as Zod.infer<typeof stockSchema>;
      await store.moveStock(params.id!, mode === 'add' ? { add: quantity } : { set: quantity }, reason || 'Changed by hand', user!.username);
      return { stock: (await store.variant(params.id!))!.stock };
    },
  });

  pp.routes.add({ method: 'GET', path: '/variants/:id/movements', permission: read, handler: ({ params }) => store.history(params.id!) });

  pp.routes.add({
    method: 'POST', path: '/import', permission: write, bodyLimit: 10 * 1024 * 1024,
    body: z.strictObject({ csv: z.string().max(8_000_000), dryRun: z.boolean() }),
    handler: ({ body, user, can }) => {
      const { csv: text, dryRun } = body as { csv: string; dryRun: boolean };
      return csv.importCsv(user!, text, dryRun, can(publishPermission));
    },
  });
  pp.routes.add({ method: 'GET', path: '/export', permission: read, handler: async () => ({ csv: await csv.exportCsv() }) });

  pp.routes.add({ method: 'GET', path: '/settings', permission: 'shop.settings', handler: settings });
  pp.routes.add({
    method: 'PUT', path: '/settings', permission: 'shop.settings', body: settingsSchema(z).strict(),
    handler: ({ body }) => pp.settings.set(body as Record<string, unknown>),
  });

  const secret = z.string().trim().max(300).nullable().optional();
  pp.routes.add({
    method: 'GET', path: '/payment-keys', permission: 'shop.settings',
    handler: async () => {
      const stored = await keys.read();
      // The keys never leave the server again
      return { hasSecretKey: !!stored.secretKey, hasWebhookSecret: !!stored.webhookSecret };
    },
  });
  pp.routes.add({
    method: 'PUT', path: '/payment-keys', permission: 'shop.settings', body: z.strictObject({ secretKey: secret, webhookSecret: secret }),
    handler: async ({ body }) => {
      await keys.write(body as { secretKey?: string | null; webhookSecret?: string | null });
      const stored = await keys.read();
      return { hasSecretKey: !!stored.secretKey, hasWebhookSecret: !!stored.webhookSecret };
    },
  });
}

async function ensurePages(pp: PluginContext) {
  await pp.pages.ensure({ slug: 'cart', title: 'Cart', contentJson: cartPage() });
  await pp.pages.ensure({ slug: 'checkout', title: 'Checkout', contentJson: checkoutPage() });
  await pp.pages.ensure({ slug: 'withdraw', title: 'Withdraw from a contract', contentJson: withdrawalPage() });
}

export default {
  setup(pp) {
    const react = pp.libs.react as { createElement: typeof createElement };
    const z = pp.libs.z as typeof Zod;
    const store = createStore(pp);
    pp.settings.define(settingsSchema(z));
    const settings = async () => await pp.settings.get() as unknown as ShopSettings;
    const catalog = createCatalog(pp, store, settings);

    pp.permissions.add([
      { name: 'products.read', label: 'View products' },
      { name: 'products.write', label: 'Change products, prices and stock' },
      { name: 'orders.read', label: 'View orders' },
      { name: 'orders.update', label: 'Change and refund orders' },
      { name: 'settings', label: 'Change shop settings' },
    ]);

    pp.content.defineTaxonomy('product-category', 'Product categories');
    pp.content.defineType({
      slug: 'product',
      name: 'Products',
      icon: 'package',
      fields: [
        { id: 'summary', key: 'summary', type: 'longtext', label: 'Short description' },
        { id: 'description', key: 'description', type: 'richtext', label: 'Description' },
        { id: 'image', key: 'image', type: 'image', label: 'Picture' },
        { id: 'gallery', key: 'gallery', type: 'gallery', label: 'More pictures' },
      ],
      settings: { public: true, basePath: '/products', builder: false, taxonomies: ['product-category'] },
    });

    pp.hooks.define('shop.product.price', {
      kind: 'filter', description: 'The price of a variant before it is shown', data: 'value: amount, currency, compareAmount; ctx: productId, variantId, sku, viewer',
    });
    pp.hooks.define('shop.product.purchasable', {
      kind: 'filter', description: 'Whether a variant can be bought', data: 'value: boolean; ctx: productId, variantId, sku, viewer',
    });
    pp.hooks.define('shop.stock.changed', {
      kind: 'action', description: 'The stock of a variant changed', data: 'productId, variantId, delta, quantity, reason',
    });

    pp.hooks.define('shop.cart.totals', { kind: 'filter', description: 'The totals of a cart and an order', data: 'value: subtotal, shipping, total; ctx: items, shippingMethod, viewer' });
    pp.hooks.define('shop.order.beforeCreate', { kind: 'guard', description: 'Before an order is made. Can stop it', data: 'value: email, total, currency; ctx: items, viewer' });
    pp.hooks.define('shop.payment.providers', { kind: 'filter', description: 'The ways of paying. A plugin can add its own', data: 'value: providers' });
    pp.hooks.define('shop.shipping.methods', { kind: 'filter', description: 'The ways of shipping. A plugin can add its own', data: 'value: methods' });
    for (const state of ['created', 'paid', 'shipped', 'cancelled'] as const) {
      pp.hooks.define(`shop.order.${state}`, { kind: 'action', description: `An order was ${state}`, data: 'orderId, number' });
    }

    let keys: ReturnType<typeof keyStore> | undefined;
    const providers = () => pp.filters.apply('shop.payment.providers', [
      stripeProvider(async () => keys!.read()),
      bankProvider(async () => {
        const account = await settings();
        return { holder: account.bankHolder, iban: account.bankIban, bic: account.bankBic };
      }),
    ], {});
    let pricingOf: ReturnType<typeof createCheckout>['pricing'] | undefined;
    const shipping = async () => pp.filters.apply('shop.shipping.methods', builtInShipping(await settings(), await pricingOf!.zones()), {});
    const orders = createOrders(pp, store, settings, providers);
    keys = keyStore(pp, orders.tables);
    const checkout = createCheckout(pp, store, catalog, orders, settings, providers, shipping);
    pricingOf = checkout.pricing;
    pp.jobs.define('invoice', async (payload) => {
      const order = await orders.byId((payload as { orderId: string }).orderId);
      if (order && !['pending', 'cancelled'].includes(order.status)) await orders.issueInvoice(order);
    });
    pp.jobs.define('release', (payload) => orders.release((payload as { orderId: string }).orderId));
    pp.jobs.define('old-carts', () => checkout.forgetOldCarts(), { schedule: 'daily' });

    for (const block of shopBlocks(react.createElement, z, loader(pp, catalog, settings, orders))) pp.blocks.register(block);

    pp.actions.on('entry.saved', async ({ entry }) => {
      if (entry.type === 'product') await store.ensureVariant(entry.id);
    });

    pp.filters.on('page.head', async (head, context) => {
      if (context.item?.type !== 'product' || context.page?.id !== context.item.id) return head;
      // Search engines get the price of a visitor
      const product = await catalog.product(context.item.id, null);
      if (!product?.variants.length || !context.site.siteUrl) return head;
      return `${head}${structuredData(product, context.site.siteUrl)}`;
    });

    // Orders are kept when an account is deleted, as the law asks for invoices
    pp.filters.on('member.export', async (data, { email }) => ({
      ...data,
      shopOrders: (await orders.ofEmail(email)).map(({ order, items }) => ({
        number: order.number, status: order.status, createdAt: new Date(order.createdAt * 1000).toISOString(),
        name: order.name, phone: order.phone, shippingAddress: order.shippingAddress, billingAddress: order.billingAddress,
        total: order.total, currency: order.currency, items: items.map((item) => ({ title: item.title, quantity: item.quantity })),
      })),
    }));

    routes(pp, store, settings, keys);
    checkoutRoutes(pp, checkout, orders);
    extraRoutes(pp, checkout.pricing, orders.tables, store);
  },

  async activate(pp) {
    await pp.templates.ensure({ key: 'single-product', title: 'Product', kind: 'single', type: 'product', contentJson: singleTemplate() });
    await pp.templates.ensure({ key: 'product-archive', title: 'Products', kind: 'archive', type: 'product', contentJson: archiveTemplate() });
    await ensurePages(pp);
  },

  async update(pp) {
    await ensurePages(pp);
  },
} satisfies Plugin;
