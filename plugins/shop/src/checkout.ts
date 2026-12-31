// The cart and the order. Every price and total is calculated here from the products, never taken
// from the browser

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { BatchItem } from 'drizzle-orm/batch';
import type { PluginContext } from '@pagepress/plugin-sdk';
import type { Catalog, ShownProduct, ShownVariant, Viewer } from './catalog.js';
import { formatMoney, lineTotal } from './money.js';
import { rateText } from './tax.js';
import { conflict, type Orders } from './orders.js';
import { PaymentError, type PaymentProvider } from './payments.js';
import type { ShippingMethod } from './shipping.js';
import { createPricing, normalizeCode, type Destination, type PriceLine, type Quote } from './pricing.js';
import type { ShopSettings } from './settings.js';
import { ShopError, type Store } from './store.js';
import type { Address, OrderRow, TaxSnapshot } from './tables.js';
import { fill, TEXTS } from './texts.js';
import './types.js';

export const CART_DAYS = 30;
export const RESERVE_MINUTES = 30;
export const MAX_QUANTITY = 999;
const MAX_LINES = 100;
/** Orders one address may place in an hour, so that nobody can reserve the whole stock */
const ORDERS_PER_HOUR = 10;

export interface CartLine {
  variantId: string;
  productId: string;
  title: string;
  label: string;
  sku: string | null;
  url: string;
  image: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  unitText: string;
  totalText: string;
  available: boolean;
  taxClass: string;
  weight: number;
  shippingClass: string;
  delivery: PriceLine['delivery'];
}

export interface OrderInput {
  key: string;
  email: string;
  name: string;
  phone: string;
  address: Address;
  billing?: Address & { name: string };
  note: string;
  shipping: string;
  payment: string;
  /** The total the customer saw. Only to refuse when it is another one now */
  seenTotal: number;
  company: string;
  vatId: string;
  coupon: string;
  /** Agreed to get digital content at once, and so to lose the right of withdrawal */
  consent: boolean;
}

export interface SummaryOptions {
  shipping?: string;
  country?: string;
  postcode?: string;
  vatId?: string;
  coupon?: string;
  email?: string;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const now = () => Math.floor(Date.now() / 1000);
const token = () => randomBytes(32).toString('base64url');

export function createCheckout(
  pp: PluginContext, store: Store, catalog: Catalog, orders: Orders, settings: () => Promise<ShopSettings>,
  providers: () => Promise<PaymentProvider[]>, shippingMethods: () => Promise<ShippingMethod[]>,
) {
  const { and, asc, count, eq, gt, lt, sql } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const t = orders.tables;
  const pricing = createPricing(pp, t, settings, shippingMethods);

  async function cartOf(cartToken: string | undefined): Promise<string | null> {
    if (!cartToken) return null;
    const [row] = await db.select().from(t.carts)
      .where(and(eq(t.carts.tokenHash, hash(cartToken)), gt(t.carts.createdAt, now() - CART_DAYS * 86_400)));
    return row?.id ?? null;
  }

  /** What can be ordered of a variant now, or null when it cannot be at all */
  async function offer(productId: string, variantId: string, viewer: Viewer, currency: string, known?: ShownProduct | null) {
    const product = known === undefined ? await catalog.product(productId, viewer) : known;
    const variant: ShownVariant | undefined = product?.variants.find((one) => one.id === variantId);
    if (!product || !variant || !variant.purchasable || variant.price.currency !== currency) return null;
    const stored = await store.variant(variantId);
    if (!stored) return null;
    // A digital product without a file cannot be delivered
    if (stored.delivery === 'digital' && !(await db.select({ size: t.files.size }).from(t.files).where(eq(t.files.variantId, variantId))).length) return null;
    const max = stored.trackStock ? Math.min(Math.max(stored.stock, 0), MAX_QUANTITY) : MAX_QUANTITY;
    return max > 0 ? { product, variant, max, stored } : null;
  }

  /** The cart with the prices and stock of now. What changed since the last look is told once */
  async function view(cartId: string | null, viewer: Viewer) {
    const config = await settings();
    const texts = TEXTS[config.language];
    const money = (amount: number) => formatMoney({ amount, currency: config.currency }, config.locale);
    const rows = cartId ? await db.select().from(t.cartItems).where(eq(t.cartItems.cartId, cartId)).orderBy(asc(sql`rowid`)) : [];
    const lines: CartLine[] = [];
    const changes: string[] = [];
    const products = new Map<string, ShownProduct | null>();
    for (const row of rows) {
      if (!products.has(row.productId)) products.set(row.productId, await catalog.product(row.productId, viewer));
      const found = await offer(row.productId, row.variantId, viewer, config.currency, products.get(row.productId)!);
      const product = products.get(row.productId);
      const variant = product?.variants.find((one) => one.id === row.variantId);
      const price = found?.variant.price.amount ?? row.priceSeen;
      const quantity = found ? Math.min(row.quantity, found.max) : row.quantity;
      const title = product?.title ?? row.titleSeen;
      if (!found) changes.push(fill(texts.gone, { title }));
      else {
        if (price !== row.priceSeen) changes.push(fill(texts.changedPrice, { title, old: money(row.priceSeen), new: money(price) }));
        if (quantity !== row.quantity) changes.push(fill(texts.changedStock, { title, new: quantity }));
        if (price !== row.priceSeen || quantity !== row.quantity) {
          await db.update(t.cartItems).set({ priceSeen: price, quantity, titleSeen: title })
            .where(and(eq(t.cartItems.cartId, row.cartId), eq(t.cartItems.variantId, row.variantId)));
        }
      }
      const total = lineTotal(price, quantity);
      lines.push({
        variantId: row.variantId, productId: row.productId, title, label: variant?.label ?? '', sku: variant?.sku ?? null,
        url: product?.url ?? '', image: variant?.image || product?.image || '', quantity, unitPrice: price, lineTotal: total,
        unitText: money(price), totalText: money(total), available: !!found,
        taxClass: found?.stored.taxClass ?? 'standard', weight: found?.stored.weight ?? 0,
        shippingClass: found?.stored.shippingClass ?? '', delivery: found?.stored.delivery ?? 'shipping',
      });
    }
    return { lines, changes, count: lines.reduce((sum, line) => sum + line.quantity, 0) };
  }

  /** The filter of the totals, then shipping, coupon and tax */
  const quote = (lines: CartLine[], viewer: Viewer, destination: Destination, options: { shippingId?: string; coupon?: string; email?: string }) => {
    const usable = lines.filter((line) => line.available);
    return pricing.quote(usable, {
      destination, shippingId: options.shippingId, couponCode: options.coupon,
      emailHash: options.email ? hash(options.email.trim().toLowerCase()) : null,
      adjust: (sums, shippingMethod) => pp.filters.apply('shop.cart.totals', sums, {
        items: usable.map(({ variantId, quantity, unitPrice }) => ({ variantId, quantity, unitPrice })), shippingMethod, viewer,
      }),
    });
  };

  const couponText = (found: Quote, language: keyof typeof TEXTS, money: (amount: number) => string): string => {
    const texts = TEXTS[language];
    if (found.couponProblem === 'minimum') return fill(texts.couponMinimum, { amount: money(found.coupon!.minAmount) });
    if (found.couponProblem === 'usedUp') return texts.couponUsedUp;
    if (found.couponProblem === 'invalid') return texts.couponInvalid;
    return found.coupon ? fill(texts.couponApplied, { code: found.coupon.code }) : '';
  };

  /** Everything the cart and the checkout show */
  async function summary(cartToken: string | undefined, options: SummaryOptions, viewer: Viewer) {
    const config = await settings();
    const texts = TEXTS[config.language];
    const money = (amount: number) => formatMoney({ amount, currency: config.currency }, config.locale);
    const cart = await view(await cartOf(cartToken), viewer);
    const found = await quote(cart.lines, viewer,
      { country: options.country ?? '', postcode: options.postcode ?? '', vatId: options.vatId ?? '' },
      { shippingId: options.shipping, coupon: options.coupon, email: options.email });
    const paymentMethods = [];
    for (const provider of await providers()) {
      if (await provider.enabled()) paymentMethods.push({ id: provider.id, label: provider.label(config.language) });
    }
    const shippable = !found.needsShipping || !!found.method;
    const open = found.possible && !!paymentMethods.length && shippable;
    const problem = !found.possible ? texts.noTax : !paymentMethods.length || !shippable ? texts.noCheckout : '';
    const taxed = found.treatment !== 'untaxed' && found.calculation;
    return {
      ...cart,
      lines: cart.lines.map(({ taxClass: _class, weight: _weight, shippingClass: _shipping, ...line }) => line),
      subtotalText: money(found.subtotal),
      discountText: found.discount ? `-${money(found.discount)}` : '',
      shippingText: money(found.shipping),
      taxLines: taxed ? found.calculation!.rates.filter((one) => one.tax > 0).map((one) => ({
        label: fill(config.pricesIncludeTax ? texts.taxIncluded : texts.taxAdded, { rate: rateText(one.rate) }), text: money(one.tax),
      })) : [],
      note: found.treatment === 'untaxed' ? texts.included : found.vat ? (found.treatment === 'reverse-charge' ? texts.vatValid : texts.vatInvalid) : '',
      couponMessage: cart.lines.length ? couponText(found, config.language, money) : '',
      total: found.total,
      totalText: money(found.total),
      shippingMethods: found.methods.map((method) => ({ ...method, priceText: money(method.price) })),
      shipping: found.method?.id ?? '',
      needsShipping: found.needsShipping,
      digital: cart.lines.some((line) => line.delivery === 'digital'),
      paymentMethods,
      canOrder: open && cart.lines.length > 0 && cart.lines.every((line) => line.available),
      problem,
    };
  }

  async function cartCount(cartToken: string | undefined): Promise<number> {
    const cartId = await cartOf(cartToken);
    if (!cartId) return 0;
    const [row] = await db.select({ total: sql<number>`coalesce(sum(${t.cartItems.quantity}), 0)` }).from(t.cartItems).where(eq(t.cartItems.cartId, cartId));
    return row?.total ?? 0;
  }

  /** Add to what is there. Returns the token of a new cart */
  async function add(cartToken: string | undefined, productId: string, variantId: string, quantity: number, viewer: Viewer) {
    const config = await settings();
    const texts = TEXTS[config.language];
    const found = await offer(productId, variantId, viewer, config.currency);
    if (!found) throw conflict(fill(texts.gone, { title: 'This product' }));
    let cartId = await cartOf(cartToken);
    let created: string | null = null;
    if (!cartId) {
      cartId = randomUUID();
      created = token();
      await db.insert(t.carts).values({ id: cartId, tokenHash: hash(created), createdAt: now() });
    }
    const rows = await db.select().from(t.cartItems).where(eq(t.cartItems.cartId, cartId));
    const existing = rows.find((row) => row.variantId === variantId);
    if (!existing && rows.length >= MAX_LINES) throw new ShopError('The cart is full');
    const wanted = (existing?.quantity ?? 0) + quantity;
    if (wanted > found.max) throw conflict(fill(texts.changedStock, { title: found.product.title, new: found.max }));
    const values = { quantity: wanted, titleSeen: found.product.title, priceSeen: found.variant.price.amount };
    await db.insert(t.cartItems).values({ cartId, variantId, productId, ...values })
      .onConflictDoUpdate({ target: [t.cartItems.cartId, t.cartItems.variantId], set: values });
    return { token: created, count: await cartCount(created ?? cartToken) };
  }

  /** 0 removes the line */
  async function setQuantity(cartToken: string | undefined, variantId: string, quantity: number): Promise<void> {
    const cartId = await cartOf(cartToken);
    if (!cartId) return;
    const where = and(eq(t.cartItems.cartId, cartId), eq(t.cartItems.variantId, variantId));
    if (quantity === 0) await db.delete(t.cartItems).where(where);
    else await db.update(t.cartItems).set({ quantity }).where(where);
  }

  // ─── Ordering ────────────────────────────────────────────────────────

  const byKey = async (key: string): Promise<OrderRow | null> =>
    (await db.select().from(t.orders).where(eq(t.orders.idempotencyKey, key)))[0] ?? null;

  /** Open the payment of a pending order. Calling it again gives the same payment */
  async function pay(order: OrderRow, origin: string) {
    const config = await settings();
    const known = await orders.paymentOf(order.id);
    if (known) return result(order, known.redirectUrl);
    const provider = await orders.providerOf(order);
    if (!provider) throw new PaymentError('This way of paying is not available');
    const back = `${origin}${config.checkoutPath}`;
    const items = await orders.itemsOf(order.id);
    const started = await provider.createPayment(
      { ...order, items: items.map((item) => ({ title: item.label ? `${item.title} (${item.label})` : item.title, unitPrice: item.unitPrice, quantity: item.quantity })) },
      { success: `${back}?shop_order=${order.token}`, cancel: `${back}?shop_cancel=${order.token}` },
    );
    await db.insert(t.payments).values({
      orderId: order.id, provider: provider.id, reference: started.reference, redirectUrl: started.redirectUrl ?? null,
      amount: order.total, currency: order.currency, status: 'open',
    }).onConflictDoNothing();
    return result(order, started.redirectUrl ?? null);
  }

  const result = (order: OrderRow, redirect: string | null) => ({ token: order.token, number: order.number, redirect });

  async function repeated(order: OrderRow, origin: string) {
    if (order.status === 'cancelled') throw conflict('This order was cancelled. Please check your cart and order again');
    return order.status === 'pending' ? pay(order, origin) : result(order, null);
  }

  async function place(cartToken: string | undefined, input: OrderInput, ctx: { viewer: Viewer; ip: string; origin: string }) {
    const config = await settings();
    const texts = TEXTS[config.language];
    const cartId = await cartOf(cartToken);
    if (!cartId) throw conflict(texts.emptyCart);
    // A second click, or a request sent again, gets the order of the first
    const idempotencyKey = `${cartId}:${input.key}`;
    const before = await byKey(idempotencyKey);
    if (before) return repeated(before, ctx.origin);

    const cart = await view(cartId, ctx.viewer);
    if (cart.changes.length) throw conflict(cart.changes.join(' '));
    if (!cart.lines.length) throw conflict(texts.emptyCart);
    const address = input.address;
    const sums = await quote(cart.lines, ctx.viewer, { country: address.country, postcode: address.zip, vatId: input.vatId },
      { shippingId: input.shipping, coupon: input.coupon, email: input.email });
    if (!sums.possible || !sums.calculation) throw new ShopError(texts.noTax);
    if (sums.needsShipping && (!sums.method || sums.method.id !== input.shipping)) throw new ShopError('Choose a way of shipping');
    if (sums.couponProblem) throw conflict(couponText(sums, config.language, (amount) => formatMoney({ amount, currency: config.currency }, config.locale)));
    const digital = cart.lines.some((line) => line.delivery === 'digital');
    if (digital && !input.consent) throw new ShopError(texts.consentNeeded);
    const provider = (await providers()).find((one) => one.id === input.payment);
    if (!provider || !await provider.enabled()) throw new ShopError('Choose a way of paying');
    if (!provider.manual && sums.total <= 0) throw new ShopError('There is nothing to pay online');
    if (sums.total !== input.seenTotal) throw conflict('The total has changed. Please check your cart and order again');

    await pp.filters.apply('shop.order.beforeCreate', { email: input.email, total: sums.total, currency: config.currency }, {
      items: cart.lines.map(({ variantId, quantity, unitPrice }) => ({ variantId, quantity, unitPrice })), viewer: ctx.viewer,
    });

    // An earlier try of this cart that was not paid must not stay open
    const open = await db.select().from(t.orders).where(and(eq(t.orders.cartId, cartId), eq(t.orders.status, 'pending')));
    for (const order of open) {
      const earlier = await orders.providerOf(order);
      if (earlier?.manual) continue;
      if (await orders.cancelUnpaid(order, 'Replaced by a new order') === 'paid') throw conflict('This cart was paid already');
    }

    const ipHash = hash(ctx.ip);
    const [{ total: recent } = { total: 0 }] = await db.select({ total: count() }).from(t.orders)
      .where(and(eq(t.orders.ipHash, ipHash), gt(t.orders.createdAt, now() - 3600)));
    if (recent >= ORDERS_PER_HOUR) throw Object.assign(new ShopError('Too many orders. Please try again later'), { statusCode: 429 });

    const calculation = sums.calculation;
    const tax: TaxSnapshot = {
      treatment: sums.treatment, pricesIncludeTax: config.pricesIncludeTax, rounding: config.taxRounding, country: sums.country,
      lines: calculation.lines, shipping: calculation.shipping, rates: calculation.rates,
      ...(sums.treatment === 'reverse-charge' && sums.vat && { vatCheck: { id: sums.vat.id, checkedAt: sums.vat.checkedAt } }),
    };
    const id = randomUUID();
    const number = sql<number>`(SELECT value FROM ${t.counters} WHERE ${t.counters.name} = 'order')`;
    const variants = await Promise.all(cart.lines.map((line) => store.variant(line.variantId)));
    const statements: BatchItem<'sqlite'>[] = [
      db.update(t.counters).set({ value: sql`${t.counters.value} + 1` }).where(eq(t.counters.name, 'order')),
      db.insert(t.orders).values({
        id, number, token: token(), idempotencyKey, cartId, status: 'pending', email: input.email, name: input.name,
        phone: input.phone, shippingAddress: input.address, billingAddress: input.billing ?? null, currency: config.currency,
        subtotal: sums.subtotal, shippingTotal: sums.shipping, total: sums.total, shippingMethod: sums.method?.id ?? '',
        company: input.company, vatId: sums.vat ? sums.vat.id : input.vatId, discountTotal: sums.discount, taxTotal: sums.tax, tax,
        couponCode: sums.coupon ? normalizeCode(sums.coupon.code) : '', withdrawalWaived: digital,
        shippingLabel: sums.method?.label ?? '', paymentProvider: provider.id, pricesIncludeTax: config.pricesIncludeTax,
        language: config.language, customerNote: input.note, tracking: '', attention: '', confirmed: false, ipHash, createdAt: now(),
      }),
    ];
    for (const [index, line] of cart.lines.entries()) {
      const stored = variants[index]!;
      statements.push(db.insert(t.items).values({
        orderId: id, productId: line.productId, variantId: line.variantId, title: line.title, label: line.label, sku: line.sku,
        unitPrice: line.unitPrice, quantity: line.quantity, lineTotal: line.lineTotal, taxClass: stored.taxClass, reserved: stored.trackStock,
        delivery: line.delivery,
      }));
      // The stock goes in the same transaction. When there is not enough, the whole order fails
      if (stored.trackStock) {
        statements.push(db.run(sql`INSERT INTO ${t.movements} (variant_id, delta, reason, guarded)
          VALUES (${line.variantId}, ${-line.quantity}, 'Order ' || ${number}, 1)`));
      }
    }
    statements.push(db.insert(t.events).values({ orderId: id, type: 'pending', text: 'Ordered by the customer' }));
    // Counted in this transaction: the guard of the table fails the order when the limit is reached
    if (sums.coupon) statements.push(db.insert(t.couponUses).values({ orderId: id, couponId: sums.coupon.id, emailHash: hash(input.email.trim().toLowerCase()) }));
    // Nothing to come back to: the order is binding now
    if (provider.manual) statements.push(db.delete(t.cartItems).where(eq(t.cartItems.cartId, cartId)));

    try {
      await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    } catch (error) {
      const same = await byKey(idempotencyKey);
      if (same) return repeated(same, ctx.origin);
      const message = `${String(error)} ${String((error as { cause?: unknown }).cause)}`;
      if (message.includes('shop_coupon_used_up')) throw conflict(texts.couponUsedUp);
      if (!message.includes('shop_out_of_stock')) throw error;
      throw conflict(fill(texts.gone, { title: cart.lines.map((line) => line.title).join(', ') }));
    }

    const order = (await orders.byId(id))!;
    await orders.stockChanged(await orders.itemsOf(id), -1, `Order ${order.number}`);
    if (!provider.manual) {
      await pp.jobs.add('release', { orderId: id }, { runAt: new Date((order.createdAt + RESERVE_MINUTES * 60) * 1000), uniqueKey: `release-${id}` });
    }
    let placed;
    try {
      placed = await pay(order, ctx.origin);
    } catch (error) {
      pp.log.error(`The payment of order ${order.number} could not be started`, error);
      await orders.change(id, { from: ['pending'], to: 'cancelled', text: 'The payment could not be started', restock: true });
      throw new PaymentError('The payment could not be started. Please try again or choose another way of paying');
    }
    await pp.actions.emit('shop.order.created', { orderId: id, number: order.number });
    if (provider.manual) await orders.confirm(order);
    return placed;
  }

  /** For the page after ordering. The token is secret; still, nothing personal is in the answer */
  async function status(orderToken: string) {
    const [order] = await db.select().from(t.orders).where(eq(t.orders.token, orderToken));
    if (!order) throw Object.assign(new ShopError('Order not found'), { statusCode: 404 });
    const config = await settings();
    const provider = await orders.providerOf(order);
    return {
      number: order.number,
      status: order.status,
      statusText: TEXTS[order.language].statuses[order.status],
      totalText: formatMoney({ amount: order.total, currency: order.currency }, config.locale),
      manual: !!provider?.manual,
      instructions: order.status === 'pending' ? await provider?.instructions?.(order, order.language) ?? [] : [],
    };
  }

  /** The customer came back from the payment page without paying */
  async function cancel(cartToken: string | undefined, orderToken: string) {
    const [order] = await db.select().from(t.orders).where(eq(t.orders.token, orderToken));
    const cartId = await cartOf(cartToken);
    if (!order || order.cartId !== cartId) return { cancelled: false };
    if (order.status === 'cancelled') return { cancelled: true };
    if (order.status !== 'pending' || (await orders.providerOf(order))?.manual) return { cancelled: false };
    return { cancelled: await orders.cancelUnpaid(order, 'The customer cancelled the payment') === 'cancelled' };
  }

  async function forgetOldCarts(): Promise<void> {
    const old = db.select({ id: t.carts.id }).from(t.carts).where(lt(t.carts.createdAt, now() - CART_DAYS * 86_400));
    await db.batch([
      db.delete(t.cartItems).where(sql`${t.cartItems.cartId} IN ${old}`),
      db.delete(t.carts).where(lt(t.carts.createdAt, now() - CART_DAYS * 86_400)),
    ]);
  }

  return { summary, cartCount, add, setQuantity, place, status, cancel, forgetOldCarts, pricing };
}

export type Checkout = ReturnType<typeof createCheckout>;
