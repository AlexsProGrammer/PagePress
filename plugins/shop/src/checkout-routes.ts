// The routes of the cart, checkout and orders

import type { z as Zod } from 'zod';
import type { PluginContext, PluginRequest } from '@pagepress/plugin-sdk';
import { CART_DAYS, MAX_QUANTITY, type Checkout, type OrderInput } from './checkout.js';
import type { Orders } from './orders.js';
import { STATUSES, type OrderStatus } from './states.js';
import type { Tables } from './tables.js';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';

const COOKIE = 'cart';
const LIMIT = 64 * 1024;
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
    shipping: id,
    payment: id,
    seenTotal: z.number().int().min(0),
  });

  pp.routes.add({
    method: 'GET', path: '/cart', public: true,
    handler: (request) => {
      const { shipping } = z.object({ shipping: z.string().max(100).optional() }).parse(request.query);
      return checkout.summary(request.cookie(COOKIE), shipping, viewerOf(request));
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

  // Signed by the provider. Only this marks an online order as paid
  pp.routes.add({
    method: 'POST', path: '/webhooks/:provider', public: true, rawBody: true, body: z.unknown(),
    handler: async (request) => {
      await orders.webhook(request.params.provider!, { header: request.header, rawBody: request.rawBody ?? '' });
      return { received: true };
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
  update('/refund', z.strictObject({}), (orderId, _body, user) => orders.refund(orderId, user));
  update('/notes', z.strictObject({ text: text(2000) }), (orderId, body, user) => orders.addNote(orderId, body.text, user));
  update('/tracking', z.strictObject({ tracking: z.string().trim().max(200) }), (orderId, body, user) => orders.setTracking(orderId, body.tracking, user));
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
