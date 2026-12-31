// The tables of the cart, checkout and orders

import type * as Sqlite from 'drizzle-orm/sqlite-core';
import type { PluginContext } from '@pagepress/plugin-sdk';
import type { OrderStatus } from './states.js';

export interface Address {
  street: string;
  zip: string;
  city: string;
  country: string;
}

export function createTables(pp: PluginContext) {
  const { integer, text, sqliteTable, primaryKey } = pp.libs.sqlite as typeof Sqlite;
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
    guarded: integer('guarded', { mode: 'boolean' }),
  });
  const counters = sqliteTable(table('counters'), { name: text('name').primaryKey(), value: integer('value').notNull() });

  return { carts, cartItems, orders, items, events, payments, webhookEvents, secrets, movements, counters };
}

export type Tables = ReturnType<typeof createTables>;
export type OrderRow = Tables['orders']['$inferSelect'];
export type ItemRow = Tables['items']['$inferSelect'];
