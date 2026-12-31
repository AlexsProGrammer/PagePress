// Orders after they were made: every change of their state, the stock that goes back, the emails
// and what payment providers say

import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { BatchItem } from 'drizzle-orm/batch';
import type { PluginContext } from '@pagepress/plugin-sdk';
import { formatMoney } from './money.js';
import type { PaymentEvent, PaymentProvider } from './payments.js';
import type { ShopSettings } from './settings.js';
import { canChange, type OrderStatus } from './states.js';
import { ShopError, type Store } from './store.js';
import { createTables, type ItemRow, type OrderRow } from './tables.js';
import { fill, TEXTS } from './texts.js';
import './types.js';

export const conflict = (message: string) => Object.assign(new ShopError(message), { statusCode: 409 });
export const missing = () => Object.assign(new ShopError('Order not found'), { statusCode: 404 });

type Statements = [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]];

interface Change {
  from: readonly OrderStatus[];
  to: OrderStatus;
  text: string;
  userName?: string | null;
  /** Put the reserved stock back */
  restock?: boolean;
  /** Stored with the change, such as the ID of a webhook event. A duplicate undoes all of it */
  also?: BatchItem<'sqlite'>[];
}

export function createOrders(
  pp: PluginContext, store: Store, settings: () => Promise<ShopSettings>, providers: () => Promise<PaymentProvider[]>,
) {
  const { and, asc, desc, eq, inArray, like, or, sql } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const t = createTables(pp);
  const run = (statements: BatchItem<'sqlite'>[]) => db.batch(statements as Statements);

  async function byId(id: string): Promise<OrderRow | null> {
    const [row] = await db.select().from(t.orders).where(eq(t.orders.id, id));
    return row ?? null;
  }
  const itemsOf = (orderId: string) => db.select().from(t.items).where(eq(t.items.orderId, orderId)).orderBy(asc(t.items.id));
  const paymentOf = async (orderId: string) => (await db.select().from(t.payments).where(eq(t.payments.orderId, orderId)))[0] ?? null;
  const providerOf = async (order: OrderRow) => (await providers()).find((one) => one.id === order.paymentProvider) ?? null;
  const note = (orderId: string, type: string, text: string, userName: string | null = null) =>
    db.insert(t.events).values({ orderId, type, text, userName });

  async function stockChanged(items: ItemRow[], sign: 1 | -1, reason: string): Promise<void> {
    for (const item of items.filter((one) => one.reserved)) {
      const variant = await store.variant(item.variantId);
      if (variant) {
        await pp.actions.emit('shop.stock.changed', {
          productId: item.productId, variantId: item.variantId, delta: sign * item.quantity, quantity: variant.stock, reason,
        });
      }
    }
  }

  // ─── Emails ──────────────────────────────────────────────────────────

  async function mail(order: OrderRow, kind: 'confirmation' | 'paid' | 'shipped' | 'cancelled'): Promise<void> {
    const texts = TEXTS[order.language];
    const config = await settings();
    const money = (amount: number) => formatMoney({ amount, currency: order.currency }, config.locale);
    const lines = [fill(texts.mail[`${kind}Text`], { number: order.number })];
    if (kind === 'shipped' && order.tracking) lines.push(`${texts.mail.tracking}: ${order.tracking}`);
    if (kind === 'confirmation') {
      const items = await itemsOf(order.id);
      lines.push(
        items.map((item) => `${item.quantity} × ${item.title}${item.label ? ` (${item.label})` : ''}: ${money(item.lineTotal)}`).join('\n'),
        `${texts.subtotal}: ${money(order.subtotal)}\n${order.shippingLabel}: ${money(order.shippingTotal)}\n${texts.total}: ${money(order.total)}\n${texts.included}`,
        `${texts.mail.address}:\n${order.name}\n${order.shippingAddress.street}\n${order.shippingAddress.zip} ${order.shippingAddress.city}\n${order.shippingAddress.country}`,
      );
      const provider = await providerOf(order);
      lines.push(`${texts.mail.payment}: ${provider?.label(order.language) ?? order.paymentProvider}`);
      const instructions = await provider?.instructions?.(order, order.language);
      if (instructions) lines.push(instructions.join('\n'));
    }
    try {
      await pp.email.send({ to: order.email, subject: fill(texts.mail[kind], { number: order.number }), text: lines.join('\n\n') });
    } catch (error) {
      // The order counts also when its email cannot be queued
      pp.log.error(`The email "${kind}" of order ${order.number} was not sent`, error);
    }
  }

  async function confirm(order: OrderRow): Promise<void> {
    await mail(order, 'confirmation');
    await db.update(t.orders).set({ confirmed: true }).where(eq(t.orders.id, order.id));
  }

  // ─── States ──────────────────────────────────────────────────────────

  /**
   * The only way an order changes its state. Everything is one transaction, and each statement asks
   * for the old state, so that two changes at once cannot both happen. Returns the order, or null
   */
  async function change(id: string, { from, to, text, userName = null, restock = false, also = [] }: Change): Promise<OrderRow | null> {
    const allowed = from.filter((state) => canChange(state, to));
    if (!allowed.length) return null;
    const before = await byId(id);
    if (!before) return null;
    const items = restock ? await itemsOf(id) : [];
    const stillThere = sql`EXISTS (SELECT 1 FROM ${t.orders} WHERE ${t.orders.id} = ${id} AND ${inArray(t.orders.status, allowed)})`;
    const statements: BatchItem<'sqlite'>[] = [...also];
    if (restock) {
      statements.push(
        db.run(sql`INSERT INTO ${t.movements} (variant_id, delta, reason)
          SELECT variant_id, quantity, ${`Order ${before.number} ${to}`} FROM ${t.items}
          WHERE ${t.items.orderId} = ${id} AND ${t.items.reserved} = 1 AND ${stillThere}`),
        db.update(t.items).set({ reserved: false }).where(and(eq(t.items.orderId, id), stillThere)),
      );
    }
    statements.push(
      db.run(sql`INSERT INTO ${t.events} (order_id, type, text, user_name) SELECT ${id}, ${to}, ${text}, ${userName} WHERE ${stillThere}`),
      db.update(t.orders).set({ status: to }).where(and(eq(t.orders.id, id), inArray(t.orders.status, allowed))).returning(),
    );
    const results = await run(statements) as unknown[];
    const [after] = results[results.length - 1] as OrderRow[];
    if (!after) return null;
    if (restock) await stockChanged(items, 1, `Order ${after.number} ${to}`);
    if (to === 'paid') await pp.actions.emit('shop.order.paid', { orderId: id, number: after.number });
    if (to === 'shipped') await pp.actions.emit('shop.order.shipped', { orderId: id, number: after.number });
    if (to === 'cancelled') await pp.actions.emit('shop.order.cancelled', { orderId: id, number: after.number });
    if (to === 'shipped') await mail(after, 'shipped');
    if (to === 'cancelled' && after.confirmed) await mail(after, 'cancelled');
    return after;
  }

  /** After the money arrived: the cart is done, and the customer hears of it */
  async function afterPaid(order: OrderRow): Promise<void> {
    // Only what was ordered: the customer may have added more while paying
    const ordered = db.select({ id: t.items.variantId }).from(t.items).where(eq(t.items.orderId, order.id));
    await db.delete(t.cartItems).where(and(eq(t.cartItems.cartId, order.cartId), inArray(t.cartItems.variantId, ordered)));
    if (!order.confirmed) await confirm(order);
    await mail(order, 'paid');
  }

  /**
   * Close the payment page of a pending order and cancel it, which frees the stock. `paid` when it was
   * paid meanwhile: then the webhook decides
   */
  async function cancelUnpaid(order: OrderRow, text: string, userName: string | null = null): Promise<'cancelled' | 'paid'> {
    const provider = await providerOf(order);
    const payment = await paymentOf(order.id);
    if (payment?.redirectUrl && provider?.cancelPayment && await provider.cancelPayment(payment.reference) === 'paid') return 'paid';
    await change(order.id, { from: ['pending'], to: 'cancelled', text, userName, restock: true });
    return 'cancelled';
  }

  /** The job that runs when a reservation ends */
  async function release(orderId: string): Promise<void> {
    const order = await byId(orderId);
    if (order?.status === 'pending') await cancelUnpaid(order, 'Not paid in time. The reserved stock was released');
  }

  // ─── Webhooks ────────────────────────────────────────────────────────

  async function handleEvent(providerId: string, event: PaymentEvent): Promise<void> {
    const eventId = `${providerId}:${event.id}`;
    const [seen] = await db.select().from(t.webhookEvents).where(eq(t.webhookEvents.id, eventId));
    if (seen) return;
    const remember = db.insert(t.webhookEvents).values({ id: eventId });

    let orderId = event.orderId;
    if (!orderId && event.intent) {
      const [payment] = await db.select().from(t.payments).where(and(eq(t.payments.intent, event.intent), eq(t.payments.provider, providerId)));
      orderId = payment?.orderId;
    }
    const order = orderId ? await byId(orderId) : null;
    if (!order || order.paymentProvider !== providerId) {
      await remember.onConflictDoNothing();
      return;
    }
    const flag = async (attention: string) => {
      await run([remember.onConflictDoNothing(), db.update(t.orders).set({ attention }).where(eq(t.orders.id, order.id)), note(order.id, 'attention', attention)]);
    };

    if (event.type === 'paid') {
      if (event.amount !== order.total || event.currency?.toLowerCase() !== order.currency.toLowerCase()) {
        return flag('The payment has another amount or currency than the order. Check it at the payment provider');
      }
      const paid = await change(order.id, {
        from: ['pending'], to: 'paid', text: 'Paid, as the payment provider says',
        also: [remember, db.update(t.payments).set({ status: 'paid', intent: event.intent ?? null }).where(eq(t.payments.orderId, order.id))],
      });
      if (paid) return afterPaid(paid);
      const now = await byId(order.id);
      if (now?.status === 'cancelled') {
        await db.update(t.payments).set({ status: 'paid', intent: event.intent ?? null }).where(eq(t.payments.orderId, order.id));
        return flag('Paid after the order was cancelled. Refund it');
      }
    } else if (event.type === 'expired') {
      const cancelled = await change(order.id, {
        from: ['pending'], to: 'cancelled', text: 'The payment page expired', restock: true, also: [remember],
      });
      if (cancelled) return;
    } else {
      // Refunded before we heard of the payment: the provider sends it again later
      if (order.status === 'pending') throw conflict('The payment of this order is not known yet');
      const refunded = await change(order.id, {
        from: ['paid', 'processing', 'shipped', 'completed'], to: 'refunded', text: 'Refunded, as the payment provider says',
        restock: order.status === 'paid' || order.status === 'processing',
        also: [remember, db.update(t.payments).set({ status: 'refunded' }).where(eq(t.payments.orderId, order.id))],
      });
      if (refunded) return;
      if (order.status === 'cancelled') return flag('The money of this cancelled order was refunded');
    }
    await db.insert(t.webhookEvents).values({ id: eventId }).onConflictDoNothing();
  }

  async function webhook(providerId: string, request: { header: (name: string) => string | undefined; rawBody: string }): Promise<void> {
    const provider = (await providers()).find((one) => one.id === providerId);
    if (!provider?.handleWebhook) throw missing();
    for (const event of await provider.handleWebhook(request)) {
      try {
        await handleEvent(providerId, event);
      } catch (error) {
        // The same event at the same moment: the other one did the work
        const [seen] = await db.select().from(t.webhookEvents).where(eq(t.webhookEvents.id, `${providerId}:${event.id}`));
        if (!seen) throw error;
      }
    }
  }

  // ─── Admin ───────────────────────────────────────────────────────────

  async function list({ status, search, page }: { status?: OrderStatus; search?: string; page: number }) {
    const term = search?.trim().replace(/[\\%_]/g, '');
    const where = and(
      status ? eq(t.orders.status, status) : undefined,
      term ? or(like(t.orders.email, `%${term}%`), like(t.orders.name, `%${term}%`), eq(t.orders.number, Number(term) || -1)) : undefined,
    );
    const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)` }).from(t.orders).where(where);
    const rows = await db.select().from(t.orders).where(where).orderBy(desc(t.orders.number)).limit(50).offset((page - 1) * 50);
    return {
      orders: rows.map((order) => ({
        id: order.id, number: order.number, status: order.status, name: order.name, email: order.email,
        total: order.total, currency: order.currency, attention: order.attention, createdAt: order.createdAt,
      })),
      page,
      totalPages: Math.max(1, Math.ceil(total / 50)),
    };
  }

  async function detail(id: string) {
    const order = await byId(id);
    if (!order) throw missing();
    const { token: _token, idempotencyKey: _key, cartId: _cart, ipHash: _ip, ...shown } = order;
    const payment = await paymentOf(id);
    const provider = await providerOf(order);
    return {
      order: shown,
      manual: !!provider?.manual,
      paymentLabel: provider?.label('en') ?? order.paymentProvider,
      payment: payment && { reference: payment.reference, status: payment.status },
      items: await itemsOf(id),
      history: await db.select().from(t.events).where(eq(t.events.orderId, id)).orderBy(asc(t.events.id)),
    };
  }

  /** A change by hand. A payment of an online provider is only ever told by its webhook */
  async function setStatus(id: string, to: OrderStatus, userName: string): Promise<void> {
    const order = await byId(id);
    if (!order) throw missing();
    if (to === 'refunded') throw new ShopError('Use "Refund" to give the money back');
    if (!canChange(order.status, to)) throw conflict(`An order that is ${order.status} cannot become ${to}`);
    const manual = !!(await providerOf(order))?.manual;
    if (to === 'paid' && !manual) throw new ShopError('Only the payment provider marks this order as paid');
    if (to === 'cancelled') {
      if (order.status !== 'pending' && !manual) throw new ShopError('This order was paid online. Use "Refund"');
      if (order.status === 'pending') {
        if (await cancelUnpaid(order, 'Cancelled by hand', userName) === 'paid') throw conflict('The customer has just paid this order');
        return;
      }
    }
    const after = await change(id, {
      from: [order.status], to, text: 'Changed by hand', userName, restock: to === 'cancelled',
      also: to === 'paid' ? [db.update(t.payments).set({ status: 'paid' }).where(and(eq(t.payments.orderId, id), sql`EXISTS (SELECT 1 FROM ${t.orders} WHERE ${t.orders.id} = ${id} AND ${t.orders.status} = 'pending')`))] : [],
    });
    if (!after) throw conflict('The order was changed meanwhile');
    if (to === 'paid') await afterPaid(after);
  }

  async function refund(id: string, userName: string): Promise<void> {
    const order = await byId(id);
    if (!order) throw missing();
    if (!canChange(order.status, 'refunded')) throw conflict(`An order that is ${order.status} cannot be refunded`);
    const provider = await providerOf(order);
    const payment = await paymentOf(id);
    if (!provider || !payment) throw new ShopError('The payment provider of this order is not available');
    await provider.refund({ orderId: id, reference: payment.reference, intent: payment.intent, amount: order.total });
    await change(id, {
      from: [order.status], to: 'refunded', userName,
      text: provider.manual ? 'Refunded. Send the money back by bank' : 'Refunded',
      restock: order.status === 'paid' || order.status === 'processing',
      also: [db.update(t.payments).set({ status: 'refunded' }).where(eq(t.payments.orderId, id))],
    });
  }

  async function addNote(id: string, text: string, userName: string): Promise<void> {
    if (!await byId(id)) throw missing();
    await note(id, 'note', text, userName);
  }

  async function setTracking(id: string, tracking: string, userName: string): Promise<void> {
    if (!await byId(id)) throw missing();
    await run([db.update(t.orders).set({ tracking }).where(eq(t.orders.id, id)), note(id, 'tracking', `Tracking number: ${tracking || 'removed'}`, userName)]);
  }

  return {
    tables: t, byId, itemsOf, paymentOf, providerOf, change, confirm, cancelUnpaid, release, webhook,
    stockChanged, list, detail, setStatus, refund, addNote, setTracking,
  };
}

export type Orders = ReturnType<typeof createOrders>;
