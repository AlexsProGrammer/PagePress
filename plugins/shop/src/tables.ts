// The tables of the cart, checkout and orders

import type * as Sqlite from 'drizzle-orm/sqlite-core';
import type { PluginContext } from '@pagepress/plugin-sdk';
import type { OrderStatus } from './states.js';
import type { Delivery } from './store.js';
import type { Part, Rounding, Treatment } from './tax.js';

export interface Address {
  street: string;
  zip: string;
  city: string;
  country: string;
}

/** How the tax of an order was calculated, kept so that a new rate never changes it */
export interface TaxSnapshot {
  treatment: Treatment;
  pricesIncludeTax: boolean;
  rounding: Rounding;
  country: string;
  /** In the order of the items */
  lines: Array<Part & { discount: number }>;
  shipping: Part[];
  rates: Part[];
  /** The confirmation of the VAT ID, for reverse charge */
  vatCheck?: { id: string; checkedAt: string };
}

export interface CouponRow {
  id: string;
  code: string;
  type: 'percent' | 'fixed' | 'shipping';
  value: number;
  startsAt: string;
  endsAt: string;
  minAmount: number;
  productIds: string[];
  maxUses: number;
  maxPerCustomer: number;
  active: boolean;
}

export function createTables(pp: PluginContext) {
  const { integer, text, blob, sqliteTable, primaryKey } = pp.libs.sqlite as typeof Sqlite;
  const table = pp.db.table;

  const carts = sqliteTable(table('carts'), {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at').notNull(),
  });
  const cartItems = sqliteTable(table('cart_items'), {
    cartId: text('cart_id').notNull(),
    variantId: text('variant_id').notNull(),
    productId: text('product_id').notNull(),
    quantity: integer('quantity').notNull(),
    titleSeen: text('title_seen').notNull(),
    priceSeen: integer('price_seen').notNull(),
  }, (t) => [primaryKey({ columns: [t.cartId, t.variantId] })]);
  const orders = sqliteTable(table('orders'), {
    id: text('id').primaryKey(),
    number: integer('number').notNull(),
    token: text('token').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    cartId: text('cart_id').notNull(),
    status: text('status').$type<OrderStatus>().notNull(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    shippingAddress: text('shipping_address', { mode: 'json' }).$type<Address>().notNull(),
    billingAddress: text('billing_address', { mode: 'json' }).$type<Address & { name: string }>(),
    currency: text('currency').notNull(),
    subtotal: integer('subtotal').notNull(),
    shippingTotal: integer('shipping_total').notNull(),
    total: integer('total').notNull(),
    shippingMethod: text('shipping_method').notNull(),
    shippingLabel: text('shipping_label').notNull(),
    paymentProvider: text('payment_provider').notNull(),
    pricesIncludeTax: integer('prices_include_tax', { mode: 'boolean' }).notNull(),
    language: text('language').$type<'en' | 'de'>().notNull(),
    customerNote: text('customer_note').notNull(),
    tracking: text('tracking').notNull(),
    attention: text('attention').notNull(),
    /** Whether the customer got the confirmation */
    confirmed: integer('confirmed', { mode: 'boolean' }).notNull(),
    ipHash: text('ip_hash').notNull(),
    createdAt: integer('created_at').notNull(),
    company: text('company').notNull().default(''),
    vatId: text('vat_id').notNull().default(''),
    discountTotal: integer('discount_total').notNull().default(0),
    taxTotal: integer('tax_total').notNull().default(0),
    tax: text('tax', { mode: 'json' }).$type<TaxSnapshot>(),
    couponCode: text('coupon_code').notNull().default(''),
    withdrawalWaived: integer('withdrawal_waived', { mode: 'boolean' }).notNull().default(false),
  });
  const items = sqliteTable(table('order_items'), {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: text('order_id').notNull(),
    productId: text('product_id').notNull(),
    variantId: text('variant_id').notNull(),
    title: text('title').notNull(),
    label: text('label').notNull(),
    sku: text('sku'),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotal: integer('line_total').notNull(),
    taxClass: text('tax_class').notNull(),
    reserved: integer('reserved', { mode: 'boolean' }).notNull(),
    delivery: text('delivery').$type<Delivery>().notNull().default('shipping'),
    restocked: integer('restocked').notNull().default(0),
  });
  const events = sqliteTable(table('order_events'), {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: text('order_id').notNull(),
    type: text('type').notNull(),
    text: text('text').notNull(),
    userName: text('user_name'),
    createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
  });
  const payments = sqliteTable(table('payments'), {
    orderId: text('order_id').primaryKey(),
    provider: text('provider').notNull(),
    reference: text('reference').notNull(),
    intent: text('intent'),
    redirectUrl: text('redirect_url'),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    status: text('status').$type<'open' | 'paid' | 'refunded'>().notNull(),
  });
  const webhookEvents = sqliteTable(table('webhook_events'), { id: text('id').primaryKey() });
  const secrets = sqliteTable(table('secrets'), { name: text('name').primaryKey(), value: text('value').notNull() });
  const movements = sqliteTable(table('stock_movements'), {
    id: integer('id').primaryKey({ autoIncrement: true }),
    variantId: text('variant_id').notNull(),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    guarded: integer('guarded', { mode: 'boolean' }).notNull().default(false),
  });
  const counters = sqliteTable(table('counters'), { name: text('name').primaryKey(), value: integer('value').notNull() });

  const taxRates = sqliteTable(table('tax_rates'), {
    country: text('country').notNull(),
    taxClass: text('tax_class').$type<'standard' | 'reduced'>().notNull(),
    rate: integer('rate').notNull(),
    validFrom: text('valid_from').notNull(),
  });
  const config = sqliteTable(table('config'), { name: text('name').primaryKey(), value: text('value', { mode: 'json' }).$type<unknown>().notNull() });
  const coupons = sqliteTable(table('coupons'), {
    id: text('id').primaryKey(),
    code: text('code').notNull(),
    type: text('type').$type<CouponRow['type']>().notNull(),
    value: integer('value').notNull(),
    startsAt: text('starts_at').notNull(),
    endsAt: text('ends_at').notNull(),
    minAmount: integer('min_amount').notNull(),
    productIds: text('product_ids', { mode: 'json' }).$type<string[]>().notNull(),
    maxUses: integer('max_uses').notNull(),
    maxPerCustomer: integer('max_per_customer').notNull(),
    active: integer('active', { mode: 'boolean' }).notNull(),
  });
  const couponUses = sqliteTable(table('coupon_uses'), {
    orderId: text('order_id').primaryKey(),
    couponId: text('coupon_id').notNull(),
    emailHash: text('email_hash').notNull(),
  });
  const refunds = sqliteTable(table('refunds'), {
    id: text('id').primaryKey(),
    orderId: text('order_id').notNull(),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    userName: text('user_name'),
    createdAt: integer('created_at').notNull(),
  });
  const invoices = sqliteTable(table('invoices'), {
    id: text('id').primaryKey(),
    number: integer('number').notNull(),
    label: text('label').notNull(),
    orderId: text('order_id').notNull(),
    kind: text('kind').$type<'invoice' | 'credit'>().notNull(),
    seq: integer('seq').notNull(),
    data: text('data', { mode: 'json' }).$type<unknown>().notNull(),
    pdf: blob('pdf', { mode: 'buffer' }),
    pdfSha: text('pdf_sha'),
    xml: text('xml'),
    xmlSha: text('xml_sha'),
    createdAt: integer('created_at').notNull(),
  });
  const parcels = sqliteTable(table('parcels'), {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: text('order_id').notNull(),
    carrier: text('carrier').notNull().default(''),
    tracking: text('tracking').notNull(),
  });
  const files = sqliteTable(table('files'), {
    variantId: text('variant_id').primaryKey(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    data: blob('data', { mode: 'buffer' }).notNull(),
  });
  const downloads = sqliteTable(table('downloads'), {
    tokenHash: text('token_hash').primaryKey(),
    orderId: text('order_id').notNull(),
    variantId: text('variant_id').notNull(),
    expiresAt: integer('expires_at').notNull(),
    uses: integer('uses').notNull().default(0),
    maxUses: integer('max_uses').notNull(),
  });
  const withdrawals = sqliteTable(table('withdrawals'), {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: text('order_id').notNull(),
    name: text('name').notNull(),
    reason: text('reason').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
  });

  return { taxRates, config, coupons, couponUses, refunds, invoices, parcels, files, downloads, withdrawals, carts, cartItems, orders, items, events, payments, webhookEvents, secrets, movements, counters };
}

export type Tables = ReturnType<typeof createTables>;
export type OrderRow = Tables['orders']['$inferSelect'];
export type ItemRow = Tables['items']['$inferSelect'];
