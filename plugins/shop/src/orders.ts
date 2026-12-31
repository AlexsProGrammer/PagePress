// Orders after they were made: every change of their state, the stock that goes back, the emails
// and what payment providers say

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { BatchItem } from 'drizzle-orm/batch';
import type { PluginAttachment, PluginContext } from '@pagepress/plugin-sdk';
import { createInvoices } from './invoices.js';
import { formatMoney } from './money.js';
import type { PaymentEvent, PaymentProvider } from './payments.js';
import type { ShopSettings } from './settings.js';
import { canChange, type OrderStatus } from './states.js';
import { ShopError, type Store } from './store.js';
import { createTables, type ItemRow, type OrderRow } from './tables.js';
import { rateText } from './tax.js';
import { fill, TEXTS, type Language } from './texts.js';
import './types.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

export interface RefundInput {
  /** Left out: all that is left */
  amount?: number;
  reason?: string;
  /** What goes back into stock. Left out: everything, when all is refunded before shipping */
  restock?: Array<{ itemId: number; quantity: number }>;
}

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
  const invoices = createInvoices(pp, t, settings);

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
    for (const item of items.filter((one) => one.reserved && one.quantity > 0)) {
      const variant = await store.variant(item.variantId);
      if (variant) {
        await pp.actions.emit('shop.stock.changed', {
          productId: item.productId, variantId: item.variantId, delta: sign * item.quantity, quantity: variant.stock, reason,
        });
      }
    }
  }

  // ─── Emails ──────────────────────────────────────────────────────────

  type Kind = 'confirmation' | 'paid' | 'shipped' | 'cancelled';

  async function send(order: OrderRow, subject: string, lines: string[], attachments?: PluginAttachment[]): Promise<void> {
    try {
      await pp.email.send({ to: order.email, subject, text: lines.filter(Boolean).join('\n\n'), attachments });
    } catch (error) {
      // The order counts also when its email cannot be queued
      pp.log.error(`The email "${subject}" was not sent`, error);
    }
  }

  async function link(path: string): Promise<string> {
    const base = await pp.siteUrl();
    return base && path ? `${base}${path}` : '';
  }

  const moneyOf = (order: OrderRow, locale: string) => (amount: number) => formatMoney({ amount, currency: order.currency }, locale);

  function sums(order: OrderRow, language: Language, money: (amount: number) => string): string {
    const texts = TEXTS[language];
    const taxes = order.tax?.treatment === 'untaxed' || !order.tax ? [texts.included] : order.tax.rates.filter((one) => one.tax > 0)
      .map((one) => `${fill(order.pricesIncludeTax ? texts.taxIncluded : texts.taxAdded, { rate: rateText(one.rate) })}: ${money(one.tax)}`);
    return [
      `${texts.subtotal}: ${money(order.subtotal)}`,
      ...(order.discountTotal ? [`${texts.discount} (${order.couponCode}): -${money(order.discountTotal)}`] : []),
      ...(order.shippingLabel ? [`${order.shippingLabel}: ${money(order.shippingTotal)}`] : []),
      `${texts.total}: ${money(order.total)}`,
      ...taxes,
    ].join('\n');
  }

  async function mail(order: OrderRow, kind: Kind, extra: { lines?: string[]; attachments?: PluginAttachment[] } = {}): Promise<void> {
    const texts = TEXTS[order.language];
    const config = await settings();
    const money = moneyOf(order, config.locale);
    const lines = [fill(texts.mail[`${kind}Text`], { number: order.number })];
    if (kind === 'shipped') {
      for (const parcel of await parcelsOf(order.id)) {
        lines.push(`${texts.mail.tracking}: ${parcel.carrier ? `${parcel.carrier} ` : ''}${parcel.tracking}`);
      }
    }
    if (kind === 'confirmation') {
      const items = await itemsOf(order.id);
      const address = order.shippingAddress;
      lines.push(
        items.map((item) => `${item.quantity} × ${item.title}${item.label ? ` (${item.label})` : ''}: ${money(item.lineTotal)}`).join('\n'),
        sums(order, order.language, money),
        `${texts.mail.address}:\n${[order.company, order.name].filter(Boolean).join('\n')}\n${address.street}\n${address.zip} ${address.city}\n${address.country}`,
      );
      const provider = await providerOf(order);
      lines.push(`${texts.mail.payment}: ${provider?.label(order.language) ?? order.paymentProvider}`);
      const instructions = await provider?.instructions?.(order, order.language);
      if (instructions) lines.push(instructions.join('\n'));
      if (order.withdrawalWaived) lines.push(config.digitalConsent || texts.consent);
      const withdrawal = await link(config.withdrawalFormPath);
      if (withdrawal) lines.push(`${texts.mail.withdrawalForm}: ${withdrawal}`);
    }
    lines.push(...extra.lines ?? []);
    await send(order, fill(texts.mail[kind], { number: order.number }), lines, extra.attachments);
  }

  async function confirm(order: OrderRow): Promise<void> {
    await mail(order, 'confirmation');
    await db.update(t.orders).set({ confirmed: true }).where(eq(t.orders.id, order.id));
  }

  // ─── Downloads ───────────────────────────────────────────────────────

  /** New links for the digital items of a paid order. Older ones stop working */
  async function downloadLines(order: OrderRow): Promise<string[]> {
    const digital = (await itemsOf(order.id)).filter((item) => item.delivery === 'digital');
    if (!digital.length) return [];
    const base = await pp.siteUrl();
    if (!base) {
      pp.log.error(`Order ${order.number}: no download links, because the address of the site is not set`);
      await db.update(t.orders).set({ attention: 'No download links were sent: set the address of the site, then send them again' }).where(eq(t.orders.id, order.id));
      return [];
    }
    const config = await settings();
    const expiresAt = Math.floor(Date.now() / 1000) + config.downloadDays * 86_400;
    const lines: string[] = [];
    const statements: BatchItem<'sqlite'>[] = [db.delete(t.downloads).where(eq(t.downloads.orderId, order.id))];
    for (const item of digital) {
      const token = randomBytes(32).toString('base64url');
      statements.push(db.insert(t.downloads).values({
        tokenHash: hash(token), orderId: order.id, variantId: item.variantId, expiresAt, maxUses: config.downloadLimit,
      }));
      lines.push(`${item.title}${item.label ? ` (${item.label})` : ''}: ${base}/pp-admin/api/x/shop/downloads/${token}`);
    }
    await run(statements);
    const texts = TEXTS[order.language];
    return [fill(texts.mail.downloads, { date: new Date(expiresAt * 1000).toISOString().slice(0, 10), count: config.downloadLimit }), lines.join('\n')];
  }

  /** The file behind a link, counted. Only of a paid order */
  async function download(token: string) {
    const gone = () => Object.assign(new ShopError('This link has expired'), { statusCode: 404 });
    const [row] = await db.select().from(t.downloads).where(eq(t.downloads.tokenHash, hash(token)));
    if (!row) throw gone();
    const order = await byId(row.orderId);
    if (!order || ['pending', 'cancelled', 'refunded'].includes(order.status)) throw gone();
    const [file] = await db.select().from(t.files).where(eq(t.files.variantId, row.variantId));
    if (!file) throw gone();
    const counted = await db.update(t.downloads).set({ uses: sql`${t.downloads.uses} + 1` }).where(and(
      eq(t.downloads.tokenHash, row.tokenHash), sql`${t.downloads.uses} < ${t.downloads.maxUses}`,
      sql`${t.downloads.expiresAt} > ${Math.floor(Date.now() / 1000)}`,
    )).returning();
    if (!counted.length) throw gone();
    return { name: file.name, type: file.contentType, content: file.data };
  }

  async function resendDownloads(id: string, userName: string): Promise<void> {
    const order = await byId(id);
    if (!order) throw missing();
    if (['pending', 'cancelled', 'refunded'].includes(order.status)) throw conflict('This order is not paid');
    const lines = await downloadLines(order);
    if (!lines.length) throw new ShopError('There are no downloads to send. Is the address of the site set?');
    await send(order, fill(TEXTS[order.language].mail.paid, { number: order.number }), lines);
    await note(id, 'note', 'New download links sent', userName);
  }

  // ─── Invoices ────────────────────────────────────────────────────────

  async function issueInvoice(order: OrderRow) {
    const provider = await providerOf(order);
    return invoices.issue(order, await itemsOf(order.id), {
      label: provider?.label(order.language) ?? order.paymentProvider, manual: !!provider?.manual,
    });
  }

  /** A failure never loses the payment: a job tries again */
  async function tryInvoice(order: OrderRow) {
    try {
      return await issueInvoice(order);
    } catch (error) {
      pp.log.error(`The invoice of order ${order.number} could not be made`, error);
      await pp.jobs.add('invoice', { orderId: order.id }, { runAt: new Date(Date.now() + 5 * 60_000), uniqueKey: `invoice-${order.id}` });
      return null;
    }
  }

  async function createInvoice(id: string): Promise<void> {
    const order = await byId(id);
    if (!order) throw missing();
    if (['pending', 'cancelled', 'refunded'].includes(order.status)) throw conflict('Only paid orders get an invoice');
    if (!await issueInvoice(order)) throw new ShopError('No invoice can be made: check the tax rates and the seller details in the shop settings');
  }

  /** Correct the invoice, if there is one, and send the correction */
  async function creditInvoice(order: OrderRow, amount: number | null, reason: string): Promise<void> {
    try {
      const document = await invoices.credit(order, amount, reason);
      if (!document) return;
      const texts = TEXTS[order.language];
      await send(order, fill(texts.mail.credit, { number: order.number }), [fill(texts.mail.creditText, { number: order.number })], await invoices.attachments(document));
    } catch (error) {
      pp.log.error(`The invoice of order ${order.number} could not be corrected`, error);
      await db.update(t.orders).set({ attention: 'The correction of the invoice failed. Check the invoice' }).where(eq(t.orders.id, order.id));
    }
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
          SELECT variant_id, quantity - restocked, ${`Order ${before.number} ${to}`} FROM ${t.items}
          WHERE ${t.items.orderId} = ${id} AND ${t.items.reserved} = 1 AND quantity > restocked AND ${stillThere}`),
        db.update(t.items).set({ reserved: false }).where(and(eq(t.items.orderId, id), stillThere)),
      );
    }
    // A cancelled order gives its coupon use back; a cancelled or refunded one loses its downloads
    if (to === 'cancelled') statements.push(db.delete(t.couponUses).where(and(eq(t.couponUses.orderId, id), stillThere)));
    if (to === 'cancelled' || to === 'refunded') statements.push(db.delete(t.downloads).where(and(eq(t.downloads.orderId, id), stillThere)));
    statements.push(
      db.run(sql`INSERT INTO ${t.events} (order_id, type, text, user_name) SELECT ${id}, ${to}, ${text}, ${userName} WHERE ${stillThere}`),
      db.update(t.orders).set({ status: to }).where(and(eq(t.orders.id, id), inArray(t.orders.status, allowed))).returning(),
    );
    const results = await run(statements) as unknown[];
    const [after] = results[results.length - 1] as OrderRow[];
    if (!after) return null;
    if (restock) await stockChanged(items.map((item) => ({ ...item, quantity: item.quantity - item.restocked })), 1, `Order ${after.number} ${to}`);
    if (to === 'paid') await pp.actions.emit('shop.order.paid', { orderId: id, number: after.number });
    if (to === 'shipped') await pp.actions.emit('shop.order.shipped', { orderId: id, number: after.number });
    if (to === 'cancelled') await pp.actions.emit('shop.order.cancelled', { orderId: id, number: after.number });
    if (to === 'shipped') await mail(after, 'shipped');
    if (to === 'cancelled' && after.confirmed) await mail(after, 'cancelled');
    if (to === 'cancelled') await creditInvoice(after, null, '');
    return after;
  }

  /** After the money arrived: the cart is done, and the customer hears of it */
  async function afterPaid(order: OrderRow): Promise<void> {
    // Only what was ordered: the customer may have added more while paying
    const ordered = db.select({ id: t.items.variantId }).from(t.items).where(eq(t.items.orderId, order.id));
    await db.delete(t.cartItems).where(and(eq(t.cartItems.cartId, order.cartId), inArray(t.cartItems.variantId, ordered)));
    if (!order.confirmed) await confirm(order);
    const invoice = await tryInvoice(order);
    const lines = await downloadLines(order);
    if (invoice) lines.unshift(TEXTS[order.language].mail.invoice);
    await mail(order, 'paid', { lines, attachments: invoice ? await invoices.attachments(invoice) : undefined });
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
      // Refunds made here already decided what goes back into stock, and corrected the invoice
      const known = await refundedTotal(order.id);
      const refunded = await change(order.id, {
        from: ['paid', 'processing', 'shipped', 'completed'], to: 'refunded', text: 'Refunded, as the payment provider says',
        restock: known === 0 && (order.status === 'paid' || order.status === 'processing'),
        also: [remember, db.update(t.payments).set({ status: 'refunded' }).where(eq(t.payments.orderId, order.id))],
      });
      if (refunded) {
        if (known < order.total) {
          await db.insert(t.refunds).values({ id: randomUUID(), orderId: order.id, amount: order.total - known, reason: 'Refunded at the payment provider', createdAt: Math.floor(Date.now() / 1000) });
          await creditInvoice(refunded, order.total - known, '');
        }
        return;
      }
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

  // ─── Accounts ────────────────────────────────────────────────────────

  /**
   * The orders of a member: those with their email address, which the account has confirmed.
   * So an order made as a guest appears only once the address is proved
   */
  async function ofEmail(email: string) {
    const rows = await db.select().from(t.orders).where(sql`lower(${t.orders.email}) = ${email.toLowerCase()}`)
      .orderBy(desc(t.orders.number)).limit(100);
    return Promise.all(rows.map(async (order) => ({
      order, items: await itemsOf(order.id), documents: await invoices.ofOrder(order.id),
    })));
  }

  /** The invoice of an order, only for the address it was ordered with */
  async function invoiceOfMember(documentId: string, email: string) {
    const document = await invoices.byId(documentId);
    const order = document && await byId(document.orderId);
    if (!order || order.email.toLowerCase() !== email.toLowerCase()) throw missing();
    return invoices.file(documentId, 'pdf');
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
      parcels: await parcelsOf(id),
      refunds: await refundsOf(id),
      documents: (await invoices.ofOrder(id)).map((one) => ({ id: one.id, label: one.label, kind: one.kind, electronic: !!one.xml })),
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

  const refundsOf = (orderId: string) => db.select().from(t.refunds).where(eq(t.refunds.orderId, orderId)).orderBy(asc(t.refunds.createdAt));
  const refundedTotal = async (orderId: string) => (await refundsOf(orderId)).reduce((sum, one) => sum + one.amount, 0);
  const parcelsOf = (orderId: string) => db.select().from(t.parcels).where(eq(t.parcels.orderId, orderId)).orderBy(asc(t.parcels.id));

  /** Put some of the items of an order back into stock. Never more than were ordered */
  async function restockItems(order: OrderRow, wanted: Array<{ itemId: number; quantity: number }>, userName: string): Promise<void> {
    const items = await itemsOf(order.id);
    const statements: BatchItem<'sqlite'>[] = [];
    const moved: ItemRow[] = [];
    for (const { itemId, quantity } of wanted) {
      const item = items.find((one) => one.id === itemId);
      if (!item?.reserved || quantity <= 0) continue;
      statements.push(
        // The guard of the table stops all of it when more would go back than was ordered
        db.update(t.items).set({ restocked: sql`${t.items.restocked} + ${quantity}` }).where(eq(t.items.id, itemId)),
        db.insert(t.movements).values({ variantId: item.variantId, delta: quantity, reason: `Order ${order.number} returned` }),
      );
      moved.push({ ...item, quantity });
    }
    if (!statements.length) return;
    await run([...statements, note(order.id, 'restock', 'Returned to stock', userName)]);
    await stockChanged(moved, 1, `Order ${order.number} returned`);
  }

  /** One at a time per order: the same request twice must be one refund at the provider */
  const refunding = new Set<string>();
  async function refund(id: string, input: RefundInput, userName: string): Promise<void> {
    if (refunding.has(id)) throw conflict('This order is being refunded right now');
    refunding.add(id);
    try {
      await refundNow(id, input, userName);
    } finally {
      refunding.delete(id);
    }
  }

  /** All or a part of the money back, through the provider of the order */
  async function refundNow(id: string, input: RefundInput, userName: string): Promise<void> {
    const order = await byId(id);
    if (!order) throw missing();
    if (!canChange(order.status, 'refunded')) throw conflict(`An order that is ${order.status} cannot be refunded`);
    const provider = await providerOf(order);
    const payment = await paymentOf(id);
    if (!provider || !payment) throw new ShopError('The payment provider of this order is not available');
    const before = await refundedTotal(id);
    const amount = input.amount ?? order.total - before;
    if (amount <= 0 || amount > order.total - before) throw new ShopError('At most what is left of the order can be refunded');
    const items = await itemsOf(id);
    const all = before + amount === order.total;
    const restock = input.restock ?? (all && (order.status === 'paid' || order.status === 'processing')
      ? items.map((item) => ({ itemId: item.id, quantity: item.quantity - item.restocked })) : []);
    for (const { itemId, quantity } of restock) {
      const item = items.find((one) => one.id === itemId);
      if (!item || quantity > item.quantity - item.restocked) throw new ShopError('More than was ordered cannot go back into stock');
    }

    // Stored first: the guard of the table keeps two refunds at once below the total
    const refundId = randomUUID();
    try {
      await db.insert(t.refunds).values({ id: refundId, orderId: id, amount, reason: input.reason ?? '', userName, createdAt: Math.floor(Date.now() / 1000) });
    } catch (error) {
      if (!`${String(error)} ${String((error as { cause?: unknown }).cause)}`.includes('shop_refund_too_high')) throw error;
      throw conflict('The order was changed meanwhile');
    }
    try {
      await provider.refund({ orderId: id, reference: payment.reference, intent: payment.intent, amount, before });
    } catch (error) {
      await db.delete(t.refunds).where(eq(t.refunds.id, refundId));
      throw error;
    }
    const config = await settings();
    const text = `Refunded ${moneyOf(order, config.locale)(amount)}${provider.manual ? '. Send the money back by bank' : ''}`;
    await restockItems(order, restock, userName);
    if (all) {
      await change(id, {
        from: ['paid', 'processing', 'shipped', 'completed'], to: 'refunded', userName, text,
        also: [db.update(t.payments).set({ status: 'refunded' }).where(eq(t.payments.orderId, id))],
      });
    } else await note(id, 'refund', text, userName);
    await creditInvoice(order, amount, input.reason ?? '');
  }

  async function addNote(id: string, text: string, userName: string): Promise<void> {
    if (!await byId(id)) throw missing();
    await note(id, 'note', text, userName);
  }

  async function addParcel(id: string, carrier: string, tracking: string, userName: string): Promise<void> {
    if (!await byId(id)) throw missing();
    await run([db.insert(t.parcels).values({ orderId: id, carrier, tracking }), note(id, 'tracking', `Parcel: ${carrier} ${tracking}`, userName)]);
  }

  async function removeParcel(id: string, parcelId: number, userName: string): Promise<void> {
    if (!await byId(id)) throw missing();
    const [removed] = await db.delete(t.parcels).where(and(eq(t.parcels.id, parcelId), eq(t.parcels.orderId, id))).returning();
    if (removed) await note(id, 'tracking', `Parcel removed: ${removed.tracking}`, userName);
  }

  // ─── Withdrawal ──────────────────────────────────────────────────────

  /** A consumer withdraws. It is recorded and confirmed by email; the merchant takes it from there */
  async function withdraw({ number, email, name, reason }: { number: number; email: string; name: string; reason: string }) {
    const [order] = await db.select().from(t.orders).where(eq(t.orders.number, number));
    if (!order || order.email.toLowerCase() !== email.toLowerCase()) {
      throw Object.assign(new ShopError('We cannot find an order with this number and email'), { statusCode: 404 });
    }
    const date = new Date();
    await run([
      db.insert(t.withdrawals).values({ orderId: order.id, name, reason }),
      db.update(t.orders).set({ attention: 'The customer withdrew from the contract' }).where(eq(t.orders.id, order.id)),
      note(order.id, 'withdrawal', `Withdrawal by ${name}${reason ? `: ${reason}` : ''}`),
    ]);
    const texts = TEXTS[order.language];
    await send(order, fill(texts.mail.withdrawal, { number }), [
      fill(texts.mail.withdrawalText, { number, date: `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC` }),
      `${texts.mail.withdrawalName}: ${name}`,
      reason && `${texts.mail.withdrawalReason}: ${reason}`,
    ].filter(Boolean));
    return { received: true };
  }

  return {
    tables: t, byId, itemsOf, paymentOf, providerOf, change, confirm, cancelUnpaid, release, webhook,
    stockChanged, ofEmail, invoiceOfMember, list, detail, setStatus, refund, addNote, addParcel, removeParcel, invoices, issueInvoice, createInvoice,
    download, resendDownloads, withdraw, refundedTotal,
  };
}

export type Orders = ReturnType<typeof createOrders>;
