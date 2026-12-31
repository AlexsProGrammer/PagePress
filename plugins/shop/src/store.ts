// Every query of the shop's own tables is here

import type * as Sqlite from 'drizzle-orm/sqlite-core';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { BatchItem } from 'drizzle-orm/batch';
import type { PluginContext } from '@pagepress/plugin-sdk';
import { choiceKey, type Choice, type ProductOption } from './options.js';
import { DELIVERIES_LIST } from './states.js';

export interface VariantInput {
  id?: string;
  sku: string | null;
  price: number;
  comparePrice: number | null;
  taxClass: string;
  weight: number | null;
  trackStock: boolean;
  options: Choice;
  image: string;
  active: boolean;
  /** For surcharges of shipping zones */
  shippingClass?: string;
  delivery?: Delivery;
}

export const DELIVERIES = DELIVERIES_LIST;
export type Delivery = (typeof DELIVERIES)[number];

export interface Variant extends VariantInput {
  id: string;
  productId: string;
  position: number;
  stock: number;
}

export interface ProductData {
  options: ProductOption[];
  length: number | null;
  width: number | null;
  height: number | null;
}

export class ShopError extends Error {
  /** The route answers with this status and message */
  statusCode = 400;
}

const CHUNK = 500;

export function createStore(pp: PluginContext) {
  const sqlite = pp.libs.sqlite as typeof Sqlite;
  const { and, asc, desc, eq, inArray, sql } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const { integer, text, sqliteTable } = sqlite;

  const products = sqliteTable(pp.db.table('products'), {
    productId: text('product_id').primaryKey(),
    options: text('options', { mode: 'json' }).$type<ProductOption[]>().notNull(),
    length: integer('length'),
    width: integer('width'),
    height: integer('height'),
  });
  const variants = sqliteTable(pp.db.table('variants'), {
    id: text('id').primaryKey(),
    productId: text('product_id').notNull(),
    sku: text('sku'),
    price: integer('price').notNull(),
    comparePrice: integer('compare_price'),
    taxClass: text('tax_class').notNull(),
    weight: integer('weight'),
    trackStock: integer('track_stock', { mode: 'boolean' }).notNull(),
    options: text('options', { mode: 'json' }).$type<Choice>().notNull(),
    image: text('image').notNull(),
    position: integer('position').notNull(),
    active: integer('active', { mode: 'boolean' }).notNull(),
    shippingClass: text('shipping_class').notNull().default(''),
    delivery: text('delivery').$type<Delivery>().notNull().default('shipping'),
  });
  const stock = sqliteTable(pp.db.table('stock'), {
    variantId: text('variant_id').primaryKey(),
    quantity: integer('quantity').notNull(),
  });
  const movements = sqliteTable(pp.db.table('stock_movements'), {
    id: integer('id').primaryKey({ autoIncrement: true }),
    variantId: text('variant_id').notNull(),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    userName: text('user_name'),
    createdAt: integer('created_at', { mode: 'timestamp' }),
  });

  const selectVariants = () => db.select({ variant: variants, quantity: stock.quantity }).from(variants)
    .leftJoin(stock, eq(stock.variantId, variants.id));
  const asVariant = (row: { variant: typeof variants.$inferSelect; quantity: number | null }): Variant =>
    ({ ...row.variant, stock: row.quantity ?? 0 });

  /** By product, in the order of the form */
  async function variantsOf(productIds: readonly string[]): Promise<Map<string, Variant[]>> {
    const found = new Map<string, Variant[]>();
    for (let start = 0; start < productIds.length; start += CHUNK) {
      const rows = await selectVariants().where(inArray(variants.productId, productIds.slice(start, start + CHUNK)))
        .orderBy(asc(variants.position));
      for (const variant of rows.map(asVariant)) {
        const list = found.get(variant.productId);
        if (list) list.push(variant);
        else found.set(variant.productId, [variant]);
      }
    }
    return found;
  }

  async function variant(id: string): Promise<Variant | null> {
    const [row] = await selectVariants().where(eq(variants.id, id));
    return row ? asVariant(row) : null;
  }

  async function variantBySku(sku: string): Promise<Variant | null> {
    const [row] = await selectVariants().where(eq(variants.sku, sku));
    return row ? asVariant(row) : null;
  }

  const blank = (productId: string) => ({
    id: crypto.randomUUID(), productId, sku: null, price: 0, comparePrice: null, taxClass: 'standard', weight: null,
    trackStock: false, options: {}, image: '', position: 0, active: true, shippingClass: '', delivery: 'shipping' as const,
  });

  /** Every product has at least one variant */
  async function ensureVariant(productId: string): Promise<void> {
    const [found] = await db.select({ id: variants.id }).from(variants).where(eq(variants.productId, productId)).limit(1);
    if (!found) await db.insert(variants).values(blank(productId));
  }

  async function productData(productId: string): Promise<ProductData> {
    const [row] = await db.select().from(products).where(eq(products.productId, productId));
    return row ?? { options: [], length: null, width: null, height: null };
  }

  const productStatement = (productId: string, data: ProductData) => {
    const values = { options: data.options, length: data.length, width: data.width, height: data.height };
    return db.insert(products).values({ productId, ...values }).onConflictDoUpdate({ target: products.productId, set: values });
  };

  const saveProductData = async (productId: string, data: ProductData) => { await productStatement(productId, data); };

  /**
   * Make the variants of a product these. One is matched by its ID, else its SKU, else its options.
   * Movements of a removed variant stay. Returns the variants in the order given
   */
  async function saveVariants(productId: string, input: VariantInput[], data?: ProductData): Promise<Variant[]> {
    if (input.length === 0) throw new ShopError('A product needs at least one variant');
    const skus = input.flatMap((one) => (one.sku ? [one.sku] : []));
    if (new Set(skus).size !== skus.length) throw new ShopError('Two variants have the same SKU');
    const keys = input.map((one) => choiceKey(one.options));
    if (new Set(keys).size !== keys.length) throw new ShopError('Two variants have the same options');
    for (let start = 0; start < skus.length; start += CHUNK) {
      const [taken] = await db.select({ sku: variants.sku, productId: variants.productId }).from(variants)
        .where(and(inArray(variants.sku, skus.slice(start, start + CHUNK)), sql`${variants.productId} <> ${productId}`)).limit(1);
      if (taken) throw new ShopError(`The SKU "${taken.sku}" belongs to another product`);
    }

    const before = (await variantsOf([productId])).get(productId) ?? [];
    const free = new Set(before);
    const match = (test: (old: Variant) => boolean) => {
      const found = [...free].find(test);
      if (found) free.delete(found);
      return found;
    };
    // IDs first, so that a changed SKU or option keeps its stock
    const byId = input.map((one) => (one.id ? match((old) => old.id === one.id) : undefined));
    const matched = input.map((one, index) => byId[index]
      ?? (one.sku ? match((old) => old.sku === one.sku) : undefined)
      ?? match((old) => choiceKey(old.options) === choiceKey(one.options)));

    const statements: BatchItem<'sqlite'>[] = [];
    for (const old of free) {
      statements.push(db.delete(stock).where(eq(stock.variantId, old.id)), db.delete(variants).where(eq(variants.id, old.id)));
    }
    // SKUs may be swapped between variants
    statements.push(db.update(variants).set({ sku: null }).where(eq(variants.productId, productId)));
    const ids = input.map((one, position) => {
      const id = matched[position]?.id ?? crypto.randomUUID();
      const values = {
        sku: one.sku, price: one.price, comparePrice: one.comparePrice, taxClass: one.taxClass, weight: one.weight,
        trackStock: one.trackStock, options: one.options, image: one.image, active: one.active, position,
        // Left out, they stay as they are
        ...(one.shippingClass !== undefined && { shippingClass: one.shippingClass }),
        ...(one.delivery !== undefined && { delivery: one.delivery }),
      };
      statements.push(matched[position]
        ? db.update(variants).set(values).where(eq(variants.id, id))
        : db.insert(variants).values({ id, productId, ...values }));
      return id;
    });
    if (data) statements.push(productStatement(productId, data));
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    const after = (await variantsOf([productId])).get(productId)!;
    return ids.map((id) => after.find((one) => one.id === id)!);
  }

  async function setPrice(id: string, price: number): Promise<void> {
    await db.update(variants).set({ price }).where(eq(variants.id, id));
  }

  async function setTracking(id: string): Promise<void> {
    await db.update(variants).set({ trackStock: true }).where(eq(variants.id, id));
  }

  /**
   * The only way stock changes. `set` is turned into the difference inside the statement, so that two
   * changes at once cannot lose one. Returns the change, or null when there was none
   */
  async function moveStock(id: string, change: { add: number } | { set: number }, reason: string, userName: string | null) {
    const found = await variant(id);
    if (!found) throw new ShopError('This variant does not exist');
    const value = 'add' in change ? change.add : change.set;
    if (!Number.isSafeInteger(value) || Math.abs(value) > 1_000_000_000) throw new ShopError('Stock is a whole number');
    const delta = 'add' in change
      ? sql`${value}`
      : sql`${value} - COALESCE((SELECT quantity FROM ${stock} WHERE ${stock.variantId} = ${id}), 0)`;
    const [movement] = await db.all<{ delta: number }>(sql`
      INSERT INTO ${movements} (variant_id, delta, reason, user_name)
      SELECT ${id}, ${delta}, ${reason.slice(0, 200)}, ${userName} WHERE ${delta} <> 0
      RETURNING delta`);
    if (!movement) return null;
    const quantity = (await variant(id))!.stock;
    const result = { productId: found.productId, variantId: id, delta: movement.delta, quantity, reason };
    await pp.actions.emit('shop.stock.changed', result);
    return result;
  }

  const history = (id: string) => db.select().from(movements).where(eq(movements.variantId, id)).orderBy(desc(movements.id)).limit(100);

  /** Variants of a product that was deleted for good would keep its SKUs */
  async function forget(productId: string): Promise<void> {
    await db.delete(variants).where(eq(variants.productId, productId));
    await db.delete(products).where(eq(products.productId, productId));
  }

  return {
    variantsOf, variant, variantBySku, ensureVariant, productData, saveProductData, saveVariants,
    setPrice, setTracking, moveStock, history, forget,
  };
}

export type Store = ReturnType<typeof createStore>;
