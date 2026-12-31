// Invoices: numbers without gaps from one sequence, never changed after they are made. A correction is
// a document of its own

import { createHash, randomUUID } from 'node:crypto';
import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { PluginAttachment, PluginContext } from '@pagepress/plugin-sdk';
import { renderPdf, renderXml, type DocumentData, type DocumentLine, type Party } from './documents.js';
import { today } from './pricing.js';
import type { ShopSettings } from './settings.js';
import { ShopError } from './store.js';
import { creditParts, rateText, remainingByRate, sumByRate } from './tax.js';
import type { ItemRow, OrderRow, Tables } from './tables.js';
import { TEXTS } from './texts.js';

const sha = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');

/** What is missing in the settings before an invoice can be made */
export function missingSeller(config: ShopSettings): string[] {
  return [
    !config.sellerName && 'name', !config.sellerStreet && 'street', !config.sellerZip && 'postcode', !config.sellerCity && 'city',
    !config.sellerVatId && !config.sellerTaxNumber && 'VAT ID or tax number',
  ].filter((one): one is string => !!one);
}

export function createInvoices(pp: PluginContext, tables: Tables, settings: () => Promise<ShopSettings>) {
  const { and, asc, eq, isNull, sql } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;
  const t = tables;

  type Row = typeof t.invoices.$inferSelect;
  const dataOf = (row: Row) => row.data as DocumentData;
  const ofOrder = (orderId: string) => db.select().from(t.invoices).where(eq(t.invoices.orderId, orderId)).orderBy(asc(t.invoices.seq));
  const byId = async (id: string) => (await db.select().from(t.invoices).where(eq(t.invoices.id, id)))[0] ?? null;

  /** Make the files of a document that has none yet, from its own data only */
  async function render(row: Row): Promise<Row> {
    const data = dataOf(row);
    if (!row.pdf) {
      const pdf = Buffer.from(await renderPdf(data));
      await db.update(t.invoices).set({ pdf, pdfSha: sha(pdf) }).where(and(eq(t.invoices.id, row.id), isNull(t.invoices.pdf)));
    }
    // Companies get the electronic invoice too
    if (!row.xml && data.buyer.company) {
      try {
        const xml = await renderXml(data);
        await db.update(t.invoices).set({ xml, xmlSha: sha(xml) }).where(and(eq(t.invoices.id, row.id), isNull(t.invoices.xml)));
      } catch (error) {
        pp.log.error(`The electronic invoice ${row.label} could not be made`, error);
      }
    }
    return (await byId(row.id))!;
  }

  /** Take the next number and store the document, in one transaction */
  async function store(order: OrderRow, kind: Row['kind'], seq: number, data: Omit<DocumentData, 'label'>, prefix: string): Promise<Row> {
    const id = randomUUID();
    const number = sql<number>`(SELECT value FROM ${t.counters} WHERE ${t.counters.name} = 'invoice')`;
    const label = sql<string>`${prefix} || printf('%05d', ${number})`;
    await db.batch([
      db.update(t.counters).set({ value: sql`${t.counters.value} + 1` }).where(eq(t.counters.name, 'invoice')),
      db.insert(t.invoices).values({
        id, number, label, orderId: order.id, kind, seq, createdAt: Math.floor(Date.now() / 1000),
        data: sql`json_set(${JSON.stringify(data)}, '$.label', ${label})`,
      }),
    ]);
    return render((await byId(id))!);
  }

  const buyerOf = (order: OrderRow): Party => {
    const billing = order.billingAddress ?? { ...order.shippingAddress, name: order.name };
    return {
      name: billing.name, company: order.company || undefined, street: billing.street, zip: billing.zip, city: billing.city,
      country: billing.country, email: order.email, vatId: order.vatId,
    };
  };

  /** The invoice of an order, made when there is none. Null when the order or the settings allow none */
  async function issue(order: OrderRow, items: ItemRow[], payment: { label: string; manual: boolean }): Promise<Row | null> {
    const [existing] = await ofOrder(order.id);
    if (existing) return render(existing);
    const config = await settings();
    const tax = order.tax;
    if (!tax || tax.treatment === 'untaxed' || missingSeller(config).length || order.total <= 0) return null;
    const texts = TEXTS[order.language];
    const lines: DocumentLine[] = items.map((item, index) => {
      const { rate, net, tax: amount, gross } = tax.lines[index]!;
      return { name: `${item.title}${item.label ? ` (${item.label})` : ''}`, quantity: item.quantity, rate, net, tax: amount, gross };
    });
    for (const part of tax.shipping) lines.push({ name: order.shippingLabel || texts.shipping, quantity: 1, ...part });
    const notes = {
      'small-business': config.smallBusinessNote || texts.smallBusinessNote,
      'reverse-charge': `${config.reverseChargeNote || texts.reverseChargeNote}${tax.vatCheck ? ` (VIES ${tax.vatCheck.checkedAt.slice(0, 10)})` : ''}`,
      export: config.exportNote || texts.exportNote,
      standard: '',
      untaxed: '',
    }[tax.treatment];
    const data: Omit<DocumentData, 'label'> = {
      kind: 'invoice', date: today(), delivered: today(), language: order.language, locale: config.locale, currency: order.currency,
      seller: {
        name: config.sellerName, street: config.sellerStreet, zip: config.sellerZip, city: config.sellerCity, country: config.taxHomeCountry,
        email: config.sellerEmail, phone: config.sellerPhone, vatId: config.sellerVatId, taxNumber: config.sellerTaxNumber,
      },
      buyer: buyerOf(order),
      orderNumber: order.number, treatment: tax.treatment, lines, rates: sumByRate(lines),
      net: lines.reduce((sum, one) => sum + one.net, 0), tax: lines.reduce((sum, one) => sum + one.tax, 0),
      total: lines.reduce((sum, one) => sum + one.gross, 0),
      notes: notes ? [notes] : [], footer: config.invoiceFooter,
      payment: { label: payment.label, iban: config.bankIban, manual: payment.manual },
    };
    try {
      return await store(order, 'invoice', 0, data, config.invoicePrefix);
    } catch (error) {
      // Made at the same moment: the number was not taken, and the other one counts
      const [other] = await ofOrder(order.id);
      if (other) return render(other);
      throw error;
    }
  }

  /** Correct the invoice by an amount, or by all that is left. Null when there is nothing to correct */
  async function credit(order: OrderRow, amount: number | null, reason: string): Promise<Row | null> {
    for (let attempt = 0; ; attempt++) {
      const [invoice, ...credits] = await ofOrder(order.id);
      if (!invoice) return null;
      const original = dataOf(invoice);
      const remaining = remainingByRate(original.rates, credits.map((one) => dataOf(one).rates));
      const left = remaining.reduce((sum, one) => sum + one.gross, 0);
      const take = Math.min(amount ?? left, left);
      if (take <= 0) return null;
      const parts = creditParts(remaining, take);
      const config = await settings();
      const text = reason || TEXTS[order.language].mail.refunded;
      const { label: _label, reason: _reason, refers: _refers, ...base } = original;
      const data: Omit<DocumentData, 'label'> = {
        ...base, kind: 'credit', date: today(), reason: text, refers: { label: invoice.label, date: original.date },
        lines: parts.map((part) => ({ name: `${text} (${rateText(part.rate)} %)`, quantity: 1, ...part })),
        rates: sumByRate(parts),
        net: parts.reduce((sum, one) => sum + one.net, 0), tax: parts.reduce((sum, one) => sum + one.tax, 0),
        total: take,
      };
      try {
        return await store(order, 'credit', credits.length + 1, data, config.invoicePrefix);
      } catch (error) {
        // Another correction took this place: calculate again against what it left
        if (attempt >= 5) throw error;
      }
    }
  }

  /** The stored file, checked against its checksum */
  async function file(id: string, kind: 'pdf' | 'xml'): Promise<{ name: string; type: string; content: Uint8Array }> {
    let row = await byId(id);
    if (!row) throw Object.assign(new ShopError('Document not found'), { statusCode: 404 });
    row = await render(row);
    const content = kind === 'pdf' ? row.pdf : row.xml === null ? null : Buffer.from(row.xml, 'utf8');
    if (!content) throw Object.assign(new ShopError('This document has no such file'), { statusCode: 404 });
    if (sha(content) !== (kind === 'pdf' ? row.pdfSha : row.xmlSha)) throw new ShopError('The stored file was changed: its checksum does not fit');
    return { name: `${row.label}.${kind}`, type: kind === 'pdf' ? 'application/pdf' : 'application/xml', content };
  }

  async function attachments(row: Row): Promise<PluginAttachment[]> {
    const kinds = row.xml ? ['pdf', 'xml'] as const : ['pdf'] as const;
    return Promise.all(kinds.map(async (kind) => {
      const found = await file(row.id, kind);
      return { filename: found.name, contentType: found.type, content: found.content };
    }));
  }

  return { issue, credit, ofOrder, file, attachments, byId };
}

export type Invoices = ReturnType<typeof createInvoices>;
