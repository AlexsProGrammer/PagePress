// What was sold, and a file for the accounting

import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { PluginContext } from '@pagepress/plugin-sdk';
import type { DocumentData } from './documents.js';
import { amountText, decimalsOf } from './money.js';
import type { Tables } from './tables.js';
import { rateText } from './tax.js';

export const GROUPS = ['day', 'month', 'product', 'country'] as const;
export type Group = (typeof GROUPS)[number];

export interface ReportRow {
  key: string;
  currency: string;
  /** Orders, or for products the number of items */
  count: number;
  gross: number;
  tax: number;
  refunded: number;
}

/** Paid orders. A bank transfer that is still open is not a sale yet */
const SOLD = ['paid', 'processing', 'shipped', 'completed', 'refunded'] as const;

export function createReports(pp: PluginContext, tables: Tables) {
  const { and, asc, eq, gte, inArray, lt } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const t = tables;

  /** Days in UTC, both included */
  const range = (from: string, to: string) => ({ start: Date.parse(`${from}T00:00:00Z`) / 1000, end: Date.parse(`${to}T00:00:00Z`) / 1000 + 86_400 });

  async function sales(from: string, to: string, group: Group): Promise<ReportRow[]> {
    const { start, end } = range(from, to);
    const where = and(gte(t.orders.createdAt, start), lt(t.orders.createdAt, end), inArray(t.orders.status, [...SOLD]));
    const orders = await db.select().from(t.orders).where(where);
    const refunds = await db.select({ orderId: t.refunds.orderId, amount: t.refunds.amount }).from(t.refunds)
      .innerJoin(t.orders, eq(t.orders.id, t.refunds.orderId)).where(where);
    const items = group === 'product'
      ? await db.select({ item: t.items }).from(t.items).innerJoin(t.orders, eq(t.orders.id, t.items.orderId)).where(where) : [];

    const found = new Map<string, ReportRow>();
    const add = (key: string, currency: string, values: Partial<ReportRow>) => {
      const id = `${key}\u0000${currency}`;
      const row = found.get(id) ?? { key, currency, count: 0, gross: 0, tax: 0, refunded: 0 };
      found.set(id, {
        ...row, count: row.count + (values.count ?? 0), gross: row.gross + (values.gross ?? 0), tax: row.tax + (values.tax ?? 0),
        refunded: row.refunded + (values.refunded ?? 0),
      });
    };
    if (group === 'product') {
      const byOrder = new Map(orders.map((order) => [order.id, order]));
      const seen = new Map<string, number>();
      for (const { item } of items) {
        const order = byOrder.get(item.orderId)!;
        const position = seen.get(order.id) ?? 0;
        seen.set(order.id, position + 1);
        const line = order.tax?.lines[position];
        // Refunds are not of one product, so they are not in this view
        add(item.title, order.currency, { count: item.quantity, gross: line?.gross ?? item.lineTotal, tax: line?.tax ?? 0 });
      }
    } else {
      for (const order of orders) {
        const day = new Date(order.createdAt * 1000).toISOString().slice(0, group === 'month' ? 7 : 10);
        add(group === 'country' ? order.shippingAddress.country : day, order.currency, {
          count: 1, gross: order.total, tax: order.taxTotal,
          refunded: refunds.filter((one) => one.orderId === order.id).reduce((sum, one) => sum + one.amount, 0),
        });
      }
    }
    const rows = [...found.values()];
    return group === 'day' || group === 'month' ? rows.sort((a, b) => a.key.localeCompare(b.key)) : rows.sort((a, b) => b.gross - a.gross);
  }

  /** One line for each tax rate of each invoice and correction, by the date of the document */
  async function accounting(from: string, to: string): Promise<string> {
    const { start, end } = range(from, to);
    const documents = await db.select().from(t.invoices).where(and(gte(t.invoices.createdAt, start), lt(t.invoices.createdAt, end))).orderBy(asc(t.invoices.number));
    const cell = pp.libs.csv.cell;
    const lines = [['date', 'document', 'type', 'order', 'customer', 'country', 'vat_id', 'treatment', 'rate', 'net', 'tax', 'gross', 'currency', 'payment'].join(',')];
    for (const row of documents) {
      const data = row.data as DocumentData;
      const sign = data.kind === 'credit' ? -1 : 1;
      // Numbers are ours and go in as they are: a quoted minus would be taken for a formula
      const value = (amount: number) => amountText(amount * sign, decimalsOf(data.currency));
      for (const rate of data.rates) {
        lines.push([
          data.date, cell(data.label), data.kind, String(data.orderNumber), cell(data.buyer.company || data.buyer.name), cell(data.buyer.country),
          cell(data.buyer.vatId), data.treatment, rateText(rate.rate), value(rate.net), value(rate.tax), value(rate.gross), data.currency, cell(data.payment.label),
        ].join(','));
      }
    }
    return `${lines.join('\r\n')}\r\n`;
  }

  return { sales, accounting };
}
