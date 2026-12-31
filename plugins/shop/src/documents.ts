// An invoice and its corrections as data, as a PDF and as an electronic invoice (XRechnung). The data
// holds everything, so that the files never depend on settings that change later

import { InvoiceService } from '@e-invoice-eu/core';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import * as fontkit from 'fontkit';
import font from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf';
import { amountText, decimalsOf, formatMoney } from './money.js';
import { rateText, type Part, type Treatment } from './tax.js';
import { fill, TEXTS, type Language } from './texts.js';

export interface Party {
  name: string;
  company?: string;
  street: string;
  zip: string;
  city: string;
  country: string;
  email: string;
  phone?: string;
  vatId: string;
  taxNumber?: string;
}

export interface DocumentLine extends Part {
  name: string;
  quantity: number;
}

export interface DocumentData {
  kind: 'invoice' | 'credit';
  label: string;
  date: string;
  delivered: string;
  language: Language;
  locale: string;
  currency: string;
  seller: Party;
  buyer: Party;
  orderNumber: number;
  treatment: Treatment;
  lines: DocumentLine[];
  rates: Part[];
  net: number;
  tax: number;
  total: number;
  notes: string[];
  footer: string;
  payment: { label: string; iban: string; manual: boolean };
  /** Of the invoice a correction refers to */
  refers?: { label: string; date: string };
  reason?: string;
}

// ─── PDF ───────────────────────────────────────────────────────────────

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 50;
/** Right edges of the columns of the lines */
const COLUMNS = { quantity: 330, net: 405, rate: 465, gross: A4[0] - MARGIN };

/** Break a text into lines that fit, also words that are longer than a line */
function wrap(text: string, face: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (face.widthOfTextAtSize(joined, size) <= width) { line = joined; continue; }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (face.widthOfTextAtSize(line + char, size) > width) { lines.push(line); line = ''; }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function renderPdf(data: DocumentData): Promise<Uint8Array> {
  const texts = TEXTS[data.language].document;
  const sign = data.kind === 'credit' ? -1 : 1;
  const money = (amount: number) => formatMoney({ amount: amount * sign, currency: data.currency }, data.locale);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit as never);
  const face = await pdf.embedFont(font, { subset: true });
  const date = new Date(`${data.date}T00:00:00Z`);
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  pdf.setTitle(`${texts[data.kind]} ${data.label}`);

  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - MARGIN;
  const room = (height: number) => {
    if (y - height >= MARGIN + 20) return;
    page = pdf.addPage(A4);
    y = A4[1] - MARGIN;
  };
  const draw = (text: string, x: number, size = 9) => page.drawText(text, { x, y, size, font: face, color: rgb(0.1, 0.1, 0.1) });
  const right = (text: string, edge: number, size = 9) => draw(text, edge - face.widthOfTextAtSize(text, size), size);
  const write = (text: string, size = 9, x = MARGIN, width = A4[0] - 2 * MARGIN) => {
    for (const line of wrap(text, face, size, width)) {
      room(size + 4);
      draw(line, x, size);
      y -= size + 4;
    }
  };
  const rule = () => {
    page.drawLine({ start: { x: MARGIN, y: y + 8 }, end: { x: A4[0] - MARGIN, y: y + 8 }, thickness: 0.5, color: rgb(0.6, 0.6, 0.6) });
    y -= 6;
  };

  const { seller, buyer } = data;
  const address = (party: Party) => [party.company, party.name, party.street, `${party.zip} ${party.city}`, party.country].filter(Boolean) as string[];
  write([seller.name, seller.street, `${seller.zip} ${seller.city}`, seller.country].join(' · '), 8);
  y -= 16;
  for (const line of address(buyer)) write(line, 10, MARGIN, 280);
  if (buyer.vatId) write(`${texts.vatId}: ${buyer.vatId}`, 9, MARGIN, 280);
  y -= 16;
  write(`${texts[data.kind]} ${data.label}`, 16);
  y -= 4;
  write(`${texts.date}: ${data.date}`);
  write(`${texts.delivered}: ${data.delivered}`);
  write(`${texts.order}: ${data.orderNumber}`);
  if (data.refers) write(`${texts.refersTo}: ${data.refers.label} (${data.refers.date})`);
  if (data.reason) write(`${texts.reason}: ${data.reason}`);
  y -= 14;

  draw(texts.item, MARGIN);
  right(texts.quantity, COLUMNS.quantity);
  right(texts.net, COLUMNS.net);
  right(texts.rate, COLUMNS.rate);
  right(texts.gross, COLUMNS.gross);
  y -= 12;
  rule();
  for (const line of data.lines) {
    const name = wrap(line.name, face, 9, COLUMNS.quantity - MARGIN - 40);
    room(name.length * 13 + 6);
    right(String(line.quantity), COLUMNS.quantity);
    right(money(line.net), COLUMNS.net);
    right(`${rateText(line.rate)} %`, COLUMNS.rate);
    right(money(line.gross), COLUMNS.gross);
    for (const part of name) {
      draw(part, MARGIN);
      y -= 13;
    }
  }
  room(60 + data.rates.length * 14);
  rule();
  const sum = (label: string, amount: number, size = 9) => {
    right(label, COLUMNS.rate, size);
    right(money(amount), COLUMNS.gross, size);
    y -= size + 6;
  };
  sum(texts.totalNet, data.net);
  for (const one of data.rates) sum(fill(texts.tax, { rate: rateText(one.rate), net: money(one.net) }), one.tax);
  sum(texts.total, data.total, 12);
  y -= 14;

  for (const note of data.notes) write(note);
  if (data.kind === 'invoice') write(fill(texts.paid, { payment: data.payment.label }));
  y -= 14;
  write([
    seller.name, seller.email, seller.phone,
    seller.vatId && `${texts.vatId}: ${seller.vatId}`, seller.taxNumber && `${texts.taxNumber}: ${seller.taxNumber}`,
  ].filter(Boolean).join(' · '), 8);
  if (data.footer) write(data.footer, 8);

  const pages = pdf.getPages();
  pages.forEach((one, index) => {
    one.drawText(`${texts.page} ${index + 1} / ${pages.length}`, { x: A4[0] - MARGIN - 60, y: 30, size: 8, font: face });
  });
  return pdf.save();
}

// ─── XRechnung ─────────────────────────────────────────────────────────

/** VAT categories of EN 16931, and why nothing is charged */
function category(treatment: Treatment, rate: number): { id: string; reason?: string; code?: string } {
  if (rate > 0) return { id: 'S' };
  if (treatment === 'reverse-charge') return { id: 'AE', reason: 'Reverse charge', code: 'VATEX-EU-AE' };
  if (treatment === 'export') return { id: 'G', reason: 'Export outside the EU', code: 'VATEX-EU-G' };
  if (treatment === 'small-business') return { id: 'E', reason: 'Small business, no VAT is charged' };
  return { id: 'E', reason: 'Exempt from VAT' };
}

export async function renderXml(data: DocumentData): Promise<string> {
  const decimals = decimalsOf(data.currency);
  const value = (amount: number) => amountText(amount, decimals);
  const amount = (name: string, cents: number) => ({ [name]: value(cents), [`${name}@currencyID`]: data.currency });
  const scheme = { 'cac:TaxScheme': { 'cbc:ID': 'VAT' } };
  const party = (one: Party, contact: boolean) => ({
    'cac:Party': {
      'cbc:EndpointID': one.email,
      'cbc:EndpointID@schemeID': 'EM',
      'cac:PostalAddress': {
        'cbc:StreetName': one.street, 'cbc:CityName': one.city, 'cbc:PostalZone': one.zip,
        'cac:Country': { 'cbc:IdentificationCode': one.country },
      },
      ...((one.vatId || one.taxNumber) && {
        'cac:PartyTaxScheme': [
          ...(one.vatId ? [{ 'cbc:CompanyID': one.vatId, ...scheme }] : []),
          ...(one.taxNumber ? [{ 'cbc:CompanyID': one.taxNumber, 'cac:TaxScheme': { 'cbc:ID': 'FC' } }] : []),
        ],
      }),
      'cac:PartyLegalEntity': { 'cbc:RegistrationName': one.company || one.name },
      ...(contact && { 'cac:Contact': { 'cbc:Name': one.name, 'cbc:Telephone': one.phone, 'cbc:ElectronicMail': one.email } }),
    },
  });
  const taxCategory = (rate: number, full: boolean) => {
    const found = category(data.treatment, rate);
    return {
      'cbc:ID': found.id,
      'cbc:Percent': rateText(rate),
      ...(full && found.code && { 'cbc:TaxExemptionReasonCode': found.code }),
      ...(full && found.reason && { 'cbc:TaxExemptionReason': found.reason }),
      ...scheme,
    };
  };
  const bank = data.payment.manual && data.payment.iban;
  const invoice = {
    'ubl:Invoice': {
      'cbc:ID': data.label,
      'cbc:IssueDate': data.date,
      'cbc:InvoiceTypeCode': data.kind === 'credit' ? '381' : '380',
      ...(data.notes.length && { 'cbc:Note': data.notes.join(' ') }),
      'cbc:DocumentCurrencyCode': data.currency,
      'cbc:BuyerReference': data.buyer.vatId || String(data.orderNumber),
      'cac:OrderReference': { 'cbc:ID': String(data.orderNumber) },
      ...(data.refers && { 'cac:BillingReference': [{ 'cac:InvoiceDocumentReference': { 'cbc:ID': data.refers.label, 'cbc:IssueDate': data.refers.date } }] }),
      'cac:AccountingSupplierParty': party(data.seller, true),
      'cac:AccountingCustomerParty': party(data.buyer, false),
      'cac:Delivery': {
        'cbc:ActualDeliveryDate': data.delivered,
        'cac:DeliveryLocation': { 'cac:Address': { 'cbc:CityName': data.buyer.city, 'cbc:PostalZone': data.buyer.zip, 'cac:Country': { 'cbc:IdentificationCode': data.buyer.country } } },
      },
      'cac:PaymentMeans': [{
        'cbc:PaymentMeansCode': bank ? '58' : '1',
        ...(bank && { 'cac:PayeeFinancialAccount': { 'cbc:ID': data.payment.iban.replace(/\s/g, '') } }),
      }],
      'cac:TaxTotal': [{
        ...amount('cbc:TaxAmount', data.tax),
        'cac:TaxSubtotal': data.rates.map((one) => ({
          ...amount('cbc:TaxableAmount', one.net), ...amount('cbc:TaxAmount', one.tax), 'cac:TaxCategory': taxCategory(one.rate, true),
        })),
      }],
      'cac:LegalMonetaryTotal': {
        ...amount('cbc:LineExtensionAmount', data.net),
        ...amount('cbc:TaxExclusiveAmount', data.net),
        ...amount('cbc:TaxInclusiveAmount', data.total),
        // An invoice is made after the payment; a correction is money for the buyer
        ...(data.kind === 'invoice' && amount('cbc:PrepaidAmount', data.total)),
        ...amount('cbc:PayableAmount', data.kind === 'invoice' ? 0 : data.total),
      },
      ...(data.kind === 'credit' && { 'cac:PaymentTerms': { 'cbc:Note': data.reason || 'Refund' } }),
      'cac:InvoiceLine': data.lines.map((line, index) => ({
        'cbc:ID': String(index + 1),
        'cbc:InvoicedQuantity': String(line.quantity),
        'cbc:InvoicedQuantity@unitCode': 'C62',
        ...amount('cbc:LineExtensionAmount', line.net),
        'cac:Item': { 'cbc:Name': line.name, 'cac:ClassifiedTaxCategory': taxCategory(line.rate, false) },
        'cac:Price': { 'cbc:PriceAmount': (line.net / 10 ** decimals / line.quantity).toFixed(decimals + 4), 'cbc:PriceAmount@currencyID': data.currency },
      })),
    },
  };
  const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };
  const service = new InvoiceService(quiet);
  // The library checks the structure of the data before it writes it
  return String(await service.generate(invoice as never, { format: 'XRECHNUNG-UBL', lang: data.language, noWarnings: true }));
}
