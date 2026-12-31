// The admin routes of tax rates, shipping zones, coupons, digital files and reports

import { randomUUID } from 'node:crypto';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { z as Zod } from 'zod';
import type { PluginContext } from '@pagepress/plugin-sdk';
import { normalizeCode, type Pricing } from './pricing.js';
import { createReports, GROUPS } from './reports.js';
import { BASES, type Zone } from './shipping.js';
import { ShopError, type Store } from './store.js';
import type { Tables } from './tables.js';
import type { TaxRate } from './tax.js';

const MAX_FILE = 7 * 1024 * 1024;

export function extraRoutes(pp: PluginContext, pricing: Pricing, tables: Tables, store: Store) {
  const { eq, getTableColumns, sql } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const z = pp.libs.z as typeof Zod;
  const t = tables;
  const reports = createReports(pp, tables);
  const settings = 'shop.settings';

  const country = z.string().regex(/^[A-Z]{2}$/);
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const optionalDate = z.union([date, z.literal('')]).default('');
  const amount = z.number().int().min(0).max(100_000_000);
  const name = z.string().trim().min(1).max(60);

  pp.routes.add({ method: 'GET', path: '/tax-rates', permission: settings, handler: () => pricing.rates() });
  pp.routes.add({
    method: 'PUT', path: '/tax-rates', permission: settings,
    body: z.strictObject({ rates: z.array(z.strictObject({ country, taxClass: z.enum(['standard', 'reduced']), rate: z.number().int().min(0).max(10_000), validFrom: date })).max(500) }),
    handler: async ({ body }) => {
      await pricing.saveRates((body as { rates: TaxRate[] }).rates);
      return pricing.rates();
    },
  });

  const method = z.strictObject({
    id: z.string().regex(/^[a-z0-9-]{1,30}$/),
    name,
    basis: z.enum(BASES),
    tiers: z.array(z.strictObject({ from: amount, price: amount })).min(1).max(50),
    classSurcharges: z.record(name, amount).default({}),
    freeFrom: amount.default(0),
  });
  const zone = z.strictObject({
    name,
    countries: z.array(z.union([country, z.literal('*')])).min(1).max(250),
    postcodes: z.array(z.string().trim().regex(/^[A-Za-z0-9 -]{1,12}\*?$/)).max(500).default([]),
    methods: z.array(method).max(10),
  });
  pp.routes.add({ method: 'GET', path: '/shipping-zones', permission: settings, handler: () => pricing.zones() });
  pp.routes.add({
    method: 'PUT', path: '/shipping-zones', permission: settings, body: z.strictObject({ zones: z.array(zone).max(50) }),
    handler: async ({ body }) => {
      await pricing.saveZones((body as { zones: Zone[] }).zones);
      return pricing.zones();
    },
  });

  const coupon = z.strictObject({
    id: z.string().max(100).optional(),
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,40}$/, 'Letters, digits, - and _').transform(normalizeCode),
    type: z.enum(['percent', 'fixed', 'shipping']),
    /** Basis points for percent, the smallest unit for a fixed amount */
    value: amount,
    startsAt: optionalDate,
    endsAt: optionalDate,
    minAmount: amount.default(0),
    productIds: z.array(z.string().max(100)).max(500).default([]),
    maxUses: z.number().int().min(0).max(1_000_000).default(0),
    maxPerCustomer: z.number().int().min(0).max(1_000_000).default(0),
    active: z.boolean().default(true),
  }).refine((one) => one.type !== 'percent' || one.value <= 10_000, 'At most 100 percent');
  const coupons = () => db.select({ ...getTableColumns(t.coupons), used: sql<number>`(SELECT COUNT(*) FROM ${t.couponUses} WHERE coupon_id = ${t.coupons}.id)` })
    .from(t.coupons).orderBy(t.coupons.code);
  pp.routes.add({ method: 'GET', path: '/coupons', permission: settings, handler: coupons });
  pp.routes.add({
    method: 'PUT', path: '/coupons', permission: settings, body: coupon,
    handler: async ({ body }) => {
      const { id, ...values } = body as Zod.infer<typeof coupon>;
      const [taken] = await db.select({ id: t.coupons.id }).from(t.coupons).where(eq(t.coupons.code, values.code));
      if (taken && taken.id !== id) throw new ShopError('This code exists already');
      if (id) await db.update(t.coupons).set(values).where(eq(t.coupons.id, id));
      else await db.insert(t.coupons).values({ id: randomUUID(), ...values });
      return coupons();
    },
  });

  // ─── The file of a digital variant ───────────────────────────────────

  const fileOf = async (variantId: string) => (await db.select({ name: t.files.name, size: t.files.size }).from(t.files).where(eq(t.files.variantId, variantId)))[0] ?? null;
  pp.routes.add({ method: 'GET', path: '/variants/:id/file', permission: 'shop.products.read', handler: async ({ params }) => ({ file: await fileOf(params.id!) }) });
  pp.routes.add({
    method: 'PUT', path: '/variants/:id/file', permission: 'shop.products.write', bodyLimit: 10 * 1024 * 1024,
    body: z.strictObject({
      name: z.string().trim().min(1).max(200).regex(/^[^/\\\x00-\x1f]+$/),
      type: z.string().max(100).default('application/octet-stream'),
      data: z.string().min(1).max(Math.ceil(MAX_FILE / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
    }),
    handler: async ({ params, body }) => {
      if (!await store.variant(params.id!)) throw new ShopError('This variant does not exist');
      const input = body as { name: string; type: string; data: string };
      const data = Buffer.from(input.data, 'base64');
      const values = { name: input.name, contentType: input.type || 'application/octet-stream', size: data.length, data };
      await db.insert(t.files).values({ variantId: params.id!, ...values }).onConflictDoUpdate({ target: t.files.variantId, set: values });
      return { file: await fileOf(params.id!) };
    },
  });

  // ─── Reports ─────────────────────────────────────────────────────────

  const period = { from: date, to: date };
  pp.routes.add({
    method: 'GET', path: '/reports', permission: 'shop.orders.read',
    handler: ({ query }) => {
      const found = z.object({ ...period, by: z.enum(GROUPS).default('day') }).parse(query);
      return reports.sales(found.from, found.to, found.by);
    },
  });
  pp.routes.add({
    method: 'GET', path: '/reports/accounting', permission: 'shop.orders.read',
    handler: async ({ query }) => {
      const found = z.object(period).parse(query);
      return { csv: await reports.accounting(found.from, found.to) };
    },
  });
}
