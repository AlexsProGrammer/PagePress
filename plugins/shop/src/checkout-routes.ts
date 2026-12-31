// The routes of the cart, checkout and orders

import type { z as Zod } from 'zod';
import type { PluginContext, PluginRequest } from '@pagepress/plugin-sdk';
import { CART_DAYS, MAX_QUANTITY, type Checkout, type OrderInput } from './checkout.js';
import type { Orders } from './orders.js';
import { STATUSES, type OrderStatus } from './states.js';
import { ShopError } from './store.js';
import type { Tables } from './tables.js';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';

const COOKIE = 'cart';
const LIMIT = 64 * 1024;
/** True when an address asked too often in the last hour. Kept in memory */
function createLimiter() {
  const counts = new Map<string, { since: number; count: number }>();
  return (name: string, ip: string, max: number): boolean => {
    const now = Date.now();
    if (counts.size > 10_000) counts.clear();
    const key = `${name}:${ip}`;
    const found = counts.get(key);
    if (!found || now - found.since > 3_600_000) counts.set(key, { since: now, count: 1 });
    else found.count++;
    return (counts.get(key)?.count ?? 0) > max;
  };
}

const viewerOf = ({ user }: PluginRequest) => (user ? { username: user.username, role: user.role } : null);

/** Where the payment page sends the customer back to */
function originOf(request: PluginRequest): string {
  const origin = request.header('origin') ?? `http://${request.header('host') ?? 'localhost'}`;
  return /^https?:\/\/[^/\s?#]+$/.test(origin) ? origin : '';
}

export function checkoutRoutes(pp: PluginContext, checkout: Checkout, orders: Orders) {
  const z = pp.libs.z as typeof Zod;
  const id = z.string().min(1).max(100);
  const text = (max: number) => z.string().trim().min(1).max(max);
  const quantity = z.number().int().min(1).max(MAX_QUANTITY);
  const address = { street: text(200), zip: text(20), city: text(100), country: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase()) };
  const orderSchema = z.strictObject({
    key: z.string().min(8).max(80),
    email: z.string().trim().max(254).pipe(z.email()),
    name: text(200),
    phone: z.string().trim().max(50).default(''),
    address: z.strictObject(address),
    billing: z.strictObject({ name: text(200), ...address }).optional(),
    note: z.string().trim().max(1000).default(''),
    // Empty when nothing is sent
    shipping: z.string().max(100).default(''),
    payment: id,
    seenTotal: z.number().int().min(0),
    company: z.string().trim().max(200).default(''),
    vatId: z.string().trim().max(30).default(''),
    coupon: z.string().trim().max(40).default(''),
    consent: z.boolean().default(false),
  });
  const limited = createLimiter();

  pp.routes.add({
    method: 'GET', path: '/cart', public: true,
    handler: (request) => {
      const part = (max: number) => z.string().max(max).optional();
      const options = z.object({
        shipping: part(100), country: z.string().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase()).optional().catch(undefined),
        postcode: part(20), vatId: part(30), coupon: part(40),
      }).parse(request.query);
      // Trying codes or VAT IDs over and over is not for customers
      if ((options.coupon || options.vatId) && limited('quote', request.ip, 200)) {
        throw Object.assign(new ShopError('Too many attempts. Please try again later'), { statusCode: 429 });
      }
      return checkout.summary(request.cookie(COOKIE), options, viewerOf(request));
    },
  });
  pp.routes.add({ method: 'GET', path: '/cart/count', public: true, handler: async (request) => ({ count: await checkout.cartCount(request.cookie(COOKIE)) }) });
  pp.routes.add({
    method: 'POST', path: '/cart/items', public: true, quiet: true, bodyLimit: LIMIT,
    body: z.strictObject({ productId: id, variantId: id, quantity: quantity.default(1) }),
    handler: async (request) => {
      const body = request.body as { productId: string; variantId: string; quantity: number };
      const added = await checkout.add(request.cookie(COOKIE), body.productId, body.variantId, body.quantity, viewerOf(request));
      if (added.token) request.setCookie(COOKIE, added.token, CART_DAYS * 86_400);
      return { count: added.count };
    },
  });
  pp.routes.add({
    method: 'PUT', path: '/cart/items', public: true, quiet: true, bodyLimit: LIMIT,
    body: z.strictObject({ variantId: id, quantity: z.number().int().min(0).max(MAX_QUANTITY) }),
    handler: async (request) => {
      const body = request.body as { variantId: string; quantity: number };
      await checkout.setQuantity(request.cookie(COOKIE), body.variantId, body.quantity);
      return { count: await checkout.cartCount(request.cookie(COOKIE)) };
    },
  });

  pp.routes.add({
    method: 'POST', path: '/orders', public: true, bodyLimit: LIMIT, body: orderSchema,
    handler: (request) => checkout.place(request.cookie(COOKIE), request.body as OrderInput, {
      viewer: viewerOf(request), ip: request.ip, origin: originOf(request),
    }),
  });
  const token = z.string().min(20).max(100);
  pp.routes.add({
    method: 'GET', path: '/orders/status', public: true,
    handler: (request) => checkout.status(z.object({ token }).parse(request.query).token),
  });
  pp.routes.add({
    method: 'POST', path: '/orders/cancel', public: true, bodyLimit: LIMIT, body: z.strictObject({ token }),
    handler: (request) => checkout.cancel(request.cookie(COOKIE), (request.body as { token: string }).token),
  });

  pp.routes.add({
    method: 'GET', path: '/downloads/:token', public: true,
    handler: async (request) => {
      const found = await orders.download(request.params.token!);
      return request.file(found.content, found.name, found.type);
    },
  });
  pp.routes.add({
    method: 'POST', path: '/withdrawals', public: true, bodyLimit: LIMIT,
    body: z.strictObject({
      number: z.number().int().min(1), email: z.string().trim().max(254).pipe(z.email()), name: text(200), reason: z.string().trim().max(1000).default(''),
    }),
    handler: (request) => {
      // Order numbers and addresses cannot be guessed by trying
      if (limited('withdraw', request.ip, 10)) throw Object.assign(new ShopError('Too many attempts. Please try again later'), { statusCode: 429 });
      return orders.withdraw(request.body as { number: number; email: string; name: string; reason: string });
    },
  });

  // Signed by the provider. Only this marks an online order as paid
  pp.routes.add({
    method: 'POST', path: '/webhooks/:provider', public: true, rawBody: true, body: z.unknown(),
    handler: async (request) => {
      await orders.webhook(request.params.provider!, { header: request.header, rawBody: request.rawBody ?? '' });
      return { received: true };
    },
  });

  pp.routes.add({
    method: 'GET', path: '/account/invoices/:id', public: true,
    handler: async (request) => {
      if (!request.member) throw Object.assign(new ShopError('Not found'), { statusCode: 404 });
      const found = await orders.invoiceOfMember(request.params.id!, request.member.email);
      return request.file(found.content, found.name, found.type);
    },
  });

  // ─── Admin ───────────────────────────────────────────────────────────

  pp.routes.add({
    method: 'GET', path: '/orders', permission: 'shop.orders.read',
    handler: ({ query }) => {
      const found = z.object({
        status: z.enum(STATUSES).optional(), search: z.string().max(200).optional(), page: z.coerce.number().int().min(1).default(1),
      }).parse(query);
      return orders.list(found);
    },
  });
  pp.routes.add({ method: 'GET', path: '/orders/:id', permission: 'shop.orders.read', handler: ({ params }) => orders.detail(params.id!) });

  const update = <T>(path: string, body: Zod.ZodType<T>, run: (orderId: string, body: T, userName: string) => Promise<void>) => pp.routes.add({
    method: 'POST', path: `/orders/:id${path}`, permission: 'shop.orders.update', body, bodyLimit: LIMIT,
    handler: async (request) => {
      await run(request.params.id!, request.body as T, request.user!.username);
      return orders.detail(request.params.id!);
    },
  });
  update('/status', z.strictObject({ status: z.enum(STATUSES) }), (orderId, body, user) => orders.setStatus(orderId, body.status as OrderStatus, user));
  update('/refund', z.strictObject({
    amount: z.number().int().min(1).optional(),
    reason: z.string().trim().max(200).optional(),
    restock: z.array(z.strictObject({ itemId: z.number().int(), quantity: z.number().int().min(0).max(MAX_QUANTITY) })).max(100).optional(),
  }), (orderId, body, user) => orders.refund(orderId, body, user));
  update('/invoice', z.strictObject({}), (orderId) => orders.createInvoice(orderId));
  update('/downloads', z.strictObject({}), (orderId, _body, user) => orders.resendDownloads(orderId, user));
  update('/notes', z.strictObject({ text: text(2000) }), (orderId, body, user) => orders.addNote(orderId, body.text, user));
  update('/parcels', z.strictObject({ carrier: z.string().trim().max(80).default(''), tracking: text(200) }),
    (orderId, body, user) => orders.addParcel(orderId, body.carrier, body.tracking, user));
  update('/parcels/remove', z.strictObject({ parcelId: z.number().int() }), (orderId, body, user) => orders.removeParcel(orderId, body.parcelId, user));

  for (const kind of ['pdf', 'xml'] as const) {
    pp.routes.add({
      method: 'GET', path: `/invoices/:id/${kind}`, permission: 'shop.orders.read',
      handler: async (request) => {
        const found = await orders.invoices.file(request.params.id!, kind);
        return request.file(found.content, found.name, found.type);
      },
    });
  }
}

// ─── Keys of the payment services ────────────────────────────────────

export interface StripeKeys {
  secretKey: string;
  webhookSecret: string;
}

export function keyStore(pp: PluginContext, tables: Tables) {
  const { inArray } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const NAMES = { secretKey: 'stripe.secretKey', webhookSecret: 'stripe.webhookSecret' } as const;

  async function read(): Promise<StripeKeys> {
    const rows = await db.select().from(tables.secrets).where(inArray(tables.secrets.name, Object.values(NAMES)));
    const value = (name: string) => {
      const row = rows.find((one) => one.name === name);
      if (!row) return '';
      try {
        return pp.secrets.decrypt(row.value);
      } catch (error) {
        // The key of the server changed: Stripe is off until the keys are entered again
        pp.log.error('A key of Stripe cannot be read', error);
        return '';
      }
    };
    return { secretKey: value(NAMES.secretKey), webhookSecret: value(NAMES.webhookSecret) };
  }

  /** An empty field keeps what is stored; `null` removes it */
  async function write(keys: Partial<Record<keyof StripeKeys, string | null>>): Promise<void> {
    for (const [field, value] of Object.entries(keys) as Array<[keyof StripeKeys, string | null]>) {
      const name = NAMES[field];
      if (value === null) await db.delete(tables.secrets).where(inArray(tables.secrets.name, [name]));
      else if (value) {
        const stored = pp.secrets.encrypt(value);
        await db.insert(tables.secrets).values({ name, value: stored }).onConflictDoUpdate({ target: tables.secrets.name, set: { value: stored } });
      }
    }
  }

  return { read, write };
}
