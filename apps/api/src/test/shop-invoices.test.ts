// Tax, shipping zones, coupons, invoices, refunds, downloads, withdrawal and reports of the shop, run
// in a real PagePress. The VAT service of the EU is a local mock

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { sql } from 'drizzle-orm';
import { build } from '@pagepress/cli';
import { createTestSite, type TestSite } from './site.js';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepress-invoices-'));
let site: TestSite;
let vies: http.Server;

type Cookies = Record<string, string>;
function visitor(ip: string) {
  const cookies: Cookies = {};
  return async <T = Record<string, unknown>>(method: 'GET' | 'POST', url: string, payload?: object) => {
    const response = await site.app.inject({ method, url: `/pp-admin/api/x/shop${url}`, cookies, remoteAddress: ip, ...(payload ? { payload } : {}) });
    for (const cookie of response.cookies) cookies[cookie.name] = cookie.value;
    const body = response.json() as { data: T; error?: string };
    return { status: response.statusCode, data: body.data, error: body.error };
  };
}
let address = 0;
const newVisitor = () => {
  address++;
  return visitor(`10.2.${Math.floor(address / 250)}.${address % 250}`);
};

async function admin<T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object): Promise<T> {
  const response = await site.request(method, url, payload);
  expect(response.status, `${url}: ${response.error}`).toBeLessThan(300);
  return response.data as T;
}

interface Product { id: string; variantId: string }
async function product(price: number, extra: { stock?: number; taxClass?: string; weight?: number; delivery?: string; shippingClass?: string } = {}): Promise<Product> {
  const { stock, ...variant } = extra;
  const { entry } = await admin<{ entry: { id: string } }>('POST', '/entries', { type: 'product', title: `Ware ${randomUUID().slice(0, 6)}`, published: true });
  const saved = await admin<{ variants: Array<{ id: string }> }>('PUT', `/x/shop/products/${entry.id}`, {
    options: [], length: null, width: null, height: null,
    variants: [{ sku: null, price, comparePrice: null, taxClass: 'standard', weight: null, trackStock: stock !== undefined, options: {}, image: '', active: true, ...variant }],
  });
  const variantId = saved.variants[0]!.id;
  if (stock !== undefined) await admin('POST', `/x/shop/variants/${variantId}/stock`, { mode: 'set', quantity: stock });
  return { id: entry.id, variantId };
}
const stockOf = async (item: Product) => (await admin<{ variants: Array<{ stock: number }> }>('GET', `/x/shop/products/${item.id}`)).variants[0]!.stock;

interface Summary {
  total: number; canOrder: boolean; problem: string; note: string; couponMessage: string; shipping: string; needsShipping: boolean;
  shippingMethods: Array<{ id: string; price: number }>; taxLines: Array<{ label: string; text: string }>;
}
interface Order {
  id: string; number: number; status: string; total: number; taxTotal: number; discountTotal: number; shippingTotal: number; attention: string;
  tax: { treatment: string; rates: Array<{ rate: number; net: number; tax: number; gross: number }> };
}
interface Detail {
  order: Order; items: Array<{ id: number; quantity: number }>;
  documents: Array<{ id: string; label: string; kind: string; electronic: boolean }>;
  refunds: Array<{ amount: number }>; history: Array<{ type: string; text: string }>;
}

const body = (total: number, extra: object = {}) => ({
  key: randomUUID(), email: 'buyer@example.test', name: 'Bea Buyer', address: { street: 'Main St 1', zip: '10115', city: 'Berlin', country: 'DE' },
  shipping: 'flat', payment: 'bank', seenTotal: total, ...extra,
});

interface Cart { items: Array<[Product, number]>; extra?: Record<string, unknown>; query?: string }
async function order({ items, extra = {}, query = '' }: Cart) {
  const who = newVisitor();
  for (const [item, quantity] of items) await who('POST', '/cart/items', { productId: item.id, variantId: item.variantId, quantity });
  const summary = (await who<Summary>('GET', `/cart${query}`)).data;
  const sent = body(summary.total, extra);
  const answer = await who<{ number: number; token: string }>('POST', '/orders', sent);
  return { who, summary, answer };
}
async function placed(cart: Cart): Promise<Detail> {
  const { answer } = await order(cart);
  expect(answer.status, answer.error).toBe(200);
  return detailOf(answer.data.number);
}
async function detailOf(number: number): Promise<Detail> {
  const found = (await admin<{ orders: Array<{ id: string; number: number }> }>('GET', `/x/shop/orders?search=${number}`)).orders.find((one) => one.number === number)!;
  return admin<Detail>('GET', `/x/shop/orders/${found.id}`);
}
const pay = (id: string) => admin<Detail>('POST', `/x/shop/orders/${id}/status`, { status: 'paid' });

const emails = async () => {
  const { runDueJobs } = await import('../lib/jobs.js');
  // One call runs at most 100 jobs
  while (await runDueJobs() === 100);
  const { db } = await import('../lib/db.js');
  const { emailLog } = await import('../lib/schema.js');
  return db.select().from(emailLog);
};

const file = (url: string, anonymous = false) => site.app.inject({ url: `/pp-admin/api/x/shop${url}`, cookies: anonymous ? {} : ownerCookies });
let ownerCookies: Cookies = {};

const settings = {
  currency: 'EUR', locale: 'en', pricesIncludeTax: true, language: 'en', flatRate: 500, bankHolder: 'Shop Ltd', bankIban: 'DE02120300000000202051',
  sellerName: 'Muster GmbH', sellerStreet: 'Weg 1', sellerZip: '10115', sellerCity: 'Berlin', sellerEmail: 'shop@example.test',
  sellerPhone: '+49 30 123', sellerVatId: 'DE123456789',
};
const rates = [
  { country: 'DE', taxClass: 'standard', rate: 1900, validFrom: '2021-01-01' },
  { country: 'DE', taxClass: 'reduced', rate: 700, validFrom: '2021-01-01' },
  { country: 'AT', taxClass: 'standard', rate: 2000, validFrom: '2021-01-01' },
  { country: 'AT', taxClass: 'reduced', rate: 1000, validFrom: '2021-01-01' },
];
const configure = (extra: object = {}) => admin('PUT', '/x/shop/settings', { ...settings, ...extra });

beforeAll(async () => {
  vies = http.createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    const valid = request.url!.includes('U12345678');
    response.end(JSON.stringify({ isValid: valid, userError: valid ? 'VALID' : 'INVALID' }));
  });
  await new Promise<void>((resolve) => vies.listen(0, '127.0.0.1', resolve));
  process.env.SHOP_VIES_API_BASE = `http://127.0.0.1:${(vies.address() as { port: number }).port}`;
  process.env.EMAIL_DELIVERY = 'capture';

  const folder = path.join(work, 'shop');
  fs.cpSync(path.join(ROOT, 'plugins/shop'), folder, { recursive: true, filter: (source) => !/node_modules|dist|\.zip$/.test(path.relative(ROOT, source)) });
  fs.symlinkSync(path.join(ROOT, 'plugins/shop/node_modules'), path.join(folder, 'node_modules'), 'junction');
  await build(folder);
  site = await createTestSite({ plugins: [folder] });
  const { loginAs } = await import('./helpers.js');
  ownerCookies = (await loginAs(site.app, 'super_admin')).cookies;
  await admin('PUT', '/settings', { siteUrl: 'https://shop.test' });
  await configure();
  await admin('PUT', '/x/shop/tax-rates', { rates });
}, 180_000);

afterAll(async () => {
  delete process.env.SHOP_VIES_API_BASE;
  await site?.close();
  vies.close();
  fs.rmSync(work, { recursive: true, force: true });
});

describe('tax', () => {
  it('splits goods and shipping by rate, and a new rate leaves old orders alone', async () => {
    const [full, reduced] = [await product(11900), await product(10700, { taxClass: 'reduced' })];
    const first = await placed({ items: [[full, 1], [reduced, 1]] });
    expect(first.order).toMatchObject({ total: 23100, taxTotal: 2658 });
    expect(first.order.tax.rates.map((one) => [one.rate, one.gross])).toEqual([[1900, 12163], [700, 10937]]);

    await admin('PUT', '/x/shop/tax-rates', { rates: [...rates, { country: 'DE', taxClass: 'standard', rate: 2500, validFrom: '2022-01-01' }] });
    const second = await placed({ items: [[full, 1]] });
    expect(second.order.tax.rates).toEqual([{ rate: 2500, net: 9920, tax: 2480, gross: 12400 }]);
    expect((await detailOf(first.order.number)).order).toMatchObject({ taxTotal: 2658, tax: first.order.tax });
    await admin('PUT', '/x/shop/tax-rates', { rates });
  });

  it('adds tax to net prices', async () => {
    await configure({ pricesIncludeTax: false });
    const item = await product(1000);
    expect((await placed({ items: [[item, 1]] })).order).toMatchObject({ total: 1785, taxTotal: 285 });
    await configure();
  });

  it('refuses what it has no rate for, instead of charging none', async () => {
    const item = await product(1000, { taxClass: 'luxury' });
    const { summary, answer } = await order({ items: [[item, 1]] });
    expect(summary.canOrder).toBe(false);
    expect(answer.status).toBe(400);
  });

  it('taxes by the country of delivery with OSS, and not at all with a confirmed VAT ID or outside the EU', async () => {
    await configure({ oss: true });
    const item = await product(11900);
    const vienna = { address: { street: 'Ring 1', zip: '1010', city: 'Wien', country: 'AT' } };
    const consumer = await placed({ items: [[item, 1]], extra: vienna, query: '?country=AT' });
    expect(consumer.order.tax.rates).toEqual([{ rate: 2000, net: 10334, tax: 2066, gross: 12400 }]);

    const company = await placed({ items: [[item, 1]], extra: { ...vienna, company: 'Firma AG', vatId: 'ATU12345678' }, query: '?country=AT&vatId=ATU12345678' });
    expect(company.order).toMatchObject({ total: 10420, taxTotal: 0, tax: { treatment: 'reverse-charge' } });
    const wrong = await placed({ items: [[item, 1]], extra: { ...vienna, company: 'Firma AG', vatId: 'ATU00000000' }, query: '?country=AT&vatId=ATU00000000' });
    expect(wrong.order.tax.treatment).toBe('standard');

    const swiss = await placed({ items: [[item, 1]], extra: { address: { street: 'Weg', zip: '8000', city: 'Zürich', country: 'CH' } }, query: '?country=CH' });
    expect(swiss.order).toMatchObject({ total: 10420, taxTotal: 0, tax: { treatment: 'export' } });
    await configure();
  });
});

describe('shipping zones', () => {
  it('prices by weight, country and postcode, with surcharges per class', async () => {
    await admin('PUT', '/x/shop/shipping-zones', { zones: [
      { name: 'Islands', countries: ['DE'], postcodes: ['18565', '259*'], methods: [{ id: 'post', name: 'Post', basis: 'flat', tiers: [{ from: 0, price: 1500 }] }] },
      { name: 'Germany', countries: ['DE'], postcodes: [], methods: [{ id: 'post', name: 'Post', basis: 'weight', tiers: [{ from: 0, price: 500 }, { from: 2000, price: 900 }], classSurcharges: { bulky: 1000 }, freeFrom: 100_000 }] },
    ] });
    const light = await product(1000, { weight: 500 });
    const bulky = await product(1000, { weight: 500, shippingClass: 'bulky' });
    const who = newVisitor();
    const price = async (query: string) => (await who<Summary>('GET', `/cart${query}`)).data.shippingMethods.map((one) => one.price);
    await who('POST', '/cart/items', { productId: light.id, variantId: light.variantId, quantity: 1 });
    expect(await price('')).toEqual([500]);
    expect(await price('?postcode=25980')).toEqual([1500]);
    await who('POST', '/cart/items', { productId: bulky.id, variantId: bulky.variantId, quantity: 3 });
    expect(await price('')).toEqual([1900]);
    // No zone for this country
    expect((await who<Summary>('GET', '/cart?country=FR')).data).toMatchObject({ shippingMethods: [], canOrder: false });
    await admin('PUT', '/x/shop/shipping-zones', { zones: [] });
  });
});

describe('coupons', () => {
  const coupon = (code: string, extra: object) => admin('PUT', '/x/shop/coupons', { code, type: 'fixed', value: 1000, ...extra });
  const redeem = (item: Product, code: string, extra: object = {}) => order({ items: [[item, 1]], extra: { coupon: code, ...extra }, query: `?coupon=${code}` });

  it('takes off an amount or the shipping, and says why it does not', async () => {
    await coupon('TEN', {});
    await coupon('FREESHIP', { type: 'shipping', value: 0 });
    await coupon('LATER', { startsAt: '2999-01-01' });
    await coupon('BIG', { minAmount: 100_000 });
    const item = await product(11900);
    const ten = await redeem(item, 'ten');
    expect(ten.summary).toMatchObject({ total: 11400, couponMessage: 'The coupon TEN is applied.' });
    expect((await redeem(item, 'FREESHIP')).summary.total).toBe(11900);
    for (const code of ['LATER', 'NOPE']) {
      const refused = await redeem(item, code);
      expect(refused.summary.couponMessage).toBe('This coupon cannot be used.');
      expect(refused.answer.status).toBe(409);
    }
    expect((await redeem(item, 'BIG')).summary.couponMessage).toContain('at least €1,000.00');
  });

  it('never passes its limit, also at the same moment, and a cancelled order gives the use back', async () => {
    await coupon('ONCE', { maxUses: 1 });
    const item = await product(5000);
    const people = [newVisitor(), newVisitor(), newVisitor()];
    for (const who of people) await who('POST', '/cart/items', { productId: item.id, variantId: item.variantId, quantity: 1 });
    const answers = await Promise.all(people.map((who, i) => who<{ number: number }>('POST', '/orders', body(4500, { coupon: 'ONCE', email: `p${i}@example.test` }))));
    expect(answers.map((one) => one.status).sort()).toEqual([200, 409, 409]);
    const used = await detailOf(answers.find((one) => one.status === 200)!.data.number);
    await admin('POST', `/x/shop/orders/${used.order.id}/status`, { status: 'cancelled' });
    expect((await redeem(item, 'ONCE')).answer.status).toBe(200);

    await coupon('PERSON', { maxPerCustomer: 1 });
    expect((await redeem(item, 'PERSON', { email: 'a@example.test' })).answer.status).toBe(200);
    expect((await redeem(item, 'PERSON', { email: 'A@example.test' })).answer.status).toBe(409);
    expect((await redeem(item, 'PERSON', { email: 'b@example.test' })).answer.status).toBe(200);
  });
});

describe('invoices', () => {
  it('makes a PDF and an XRechnung when a company pays, and attaches them', async () => {
    const item = await product(11900);
    const ordered = await placed({ items: [[item, 2]], extra: { company: 'Acme GmbH' } });
    expect(ordered.documents).toEqual([]);
    const paid = await pay(ordered.order.id);
    expect(paid.documents).toMatchObject([{ kind: 'invoice', electronic: true }]);
    const [invoice] = paid.documents;

    const pdf = await file(`/invoices/${invoice!.id}/pdf`);
    expect(pdf.headers['content-disposition']).toContain(`${invoice!.label}.pdf`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const xml = (await file(`/invoices/${invoice!.id}/xml`)).body;
    expect(xml).toContain('xrechnung_3.0');
    expect(xml).toContain(`<cbc:ID>${invoice!.label}</cbc:ID>`);
    expect(xml).toContain('>243.00</cbc:TaxInclusiveAmount>');
    expect((await file(`/invoices/${invoice!.id}/pdf`, true)).statusCode).toBe(401);

    const mail = (await emails()).find((one) => one.subject === `Order ${ordered.order.number}: payment received`)!;
    expect(mail.text).toContain(`[Attachment: ${invoice!.label}.pdf`);
    expect(mail.text).toContain(`[Attachment: ${invoice!.label}.xml`);
  });

  it('never changes an invoice, and corrects it with documents of their own', async () => {
    const [full, reduced] = [await product(11900, { stock: 5 }), await product(10700, { taxClass: 'reduced' })];
    const ordered = await placed({ items: [[full, 2], [reduced, 1]] });
    const paid = await pay(ordered.order.id);
    const [invoice] = paid.documents;
    const before = (await file(`/invoices/${invoice!.id}/pdf`)).rawPayload;

    const { db } = await import('../lib/db.js');
    await expect(db.run(sql`UPDATE plg_shop_invoices SET data = '{}' WHERE id = ${invoice!.id}`)).rejects.toThrow();
    await expect(db.run(sql`UPDATE plg_shop_invoices SET pdf = x'00' WHERE id = ${invoice!.id}`)).rejects.toThrow();
    await expect(db.run(sql`DELETE FROM plg_shop_invoices WHERE id = ${invoice!.id}`)).rejects.toThrow();

    const refund = (payload: object) => site.request('POST', `/x/shop/orders/${ordered.order.id}/refund`, payload);
    expect((await refund({ amount: ordered.order.total + 1 })).status).toBe(400);
    expect((await refund({ amount: 100, restock: [{ itemId: paid.items[0]!.id, quantity: 3 }] })).status).toBe(400);
    const partial = (await refund({ amount: 5000, reason: 'Scratched', restock: [{ itemId: paid.items[0]!.id, quantity: 1 }] })).data as Detail;
    expect(partial.order.status).toBe('paid');
    expect(await stockOf(full)).toBe(4);
    // All that is left: one item goes back, the other was returned already
    const rest = (await refund({})).data as Detail;
    expect(rest.order.status).toBe('refunded');
    expect(await stockOf(full)).toBe(5);
    expect(rest.refunds.map((one) => one.amount)).toEqual([5000, ordered.order.total - 5000]);
    expect(rest.documents.map((one) => one.kind)).toEqual(['invoice', 'credit', 'credit']);
    expect((await refund({})).status).toBe(409);
    expect((await file(`/invoices/${invoice!.id}/pdf`)).rawPayload.equals(before)).toBe(true);

    // The corrections take back exactly what was invoiced
    const { csv } = await admin<{ csv: string }>('GET', '/x/shop/reports/accounting?from=2000-01-01&to=2999-01-01');
    const rows = csv.trim().split('\r\n').map((line) => line.split(',')).filter((cells) => cells[3] === String(ordered.order.number));
    for (const column of [9, 10, 11]) expect(rows.reduce((sum, cells) => sum + Math.round(Number(cells[column]) * 100), 0)).toBe(0);
  });

  it('gives 100 orders paid at the same moment numbers without gaps or doubles', async () => {
    const item = await product(1000);
    const orders: string[] = [];
    for (let i = 0; i < 100; i += 10) {
      orders.push(...await Promise.all(Array.from({ length: 10 }, async () => {
        const { answer } = await order({ items: [[item, 1]] });
        return (await detailOf(answer.data.number)).order.id;
      })));
    }
    await Promise.all(orders.map(pay));
    const { db } = await import('../lib/db.js');
    const numbers = (await db.all<{ number: number }>(sql`SELECT number FROM plg_shop_invoices ORDER BY number`)).map((row) => row.number);
    expect(numbers.length).toBeGreaterThanOrEqual(100);
    expect(numbers).toEqual(numbers.map((_n, index) => index + 1));
    const [{ total }] = await db.all<{ total: number }>(sql`SELECT COUNT(DISTINCT order_id) AS total FROM plg_shop_invoices WHERE kind = 'invoice' AND pdf IS NOT NULL`) as [{ total: number }];
    expect(total).toBeGreaterThanOrEqual(100);
  }, 300_000);
});

describe('digital products', () => {
  it('asks for consent, and gives links that are counted and expire', async () => {
    const item = await product(1000, { delivery: 'digital' });
    const without = await order({ items: [[item, 1]] });
    expect(without.answer.status).toBe(409);
    await admin('PUT', `/x/shop/variants/${item.variantId}/file`, { name: 'Büch.txt', type: 'text/plain', data: Buffer.from('the book').toString('base64') });

    expect((await order({ items: [[item, 1]] })).answer.status).toBe(400);
    const ordered = await placed({ items: [[item, 1]], extra: { consent: true, shipping: '' } });
    expect(ordered.order).toMatchObject({ total: 1000, shippingTotal: 0 });
    await configure({ downloadLimit: 2 });
    await pay(ordered.order.id);
    const link = async () => (await emails()).filter((one) => one.subject === `Order ${ordered.order.number}: payment received`)
      .flatMap((one) => [...(one.text ?? '').matchAll(/https:\/\/shop\.test\/pp-admin\/api\/x\/shop(\/downloads\/[\w-]+)/g)].map((match) => match[1]!)).at(-1)!;
    const first = await link();
    const download = await file(first, true);
    expect([download.statusCode, download.body]).toEqual([200, 'the book']);
    expect(download.headers['content-disposition']).toContain("filename*=UTF-8''B%C3%BCch.txt");
    expect((await file(first, true)).statusCode).toBe(200);
    expect((await file(first, true)).statusCode).toBe(404);

    const { db } = await import('../lib/db.js');
    await admin('POST', `/x/shop/orders/${ordered.order.id}/downloads`, {});
    const second = await link();
    expect(second).not.toBe(first);
    await db.run(sql`UPDATE plg_shop_downloads SET expires_at = 1`);
    expect((await file(second, true)).statusCode).toBe(404);
    await configure();
  });
});

describe('withdrawal', () => {
  it('has its own page, records the withdrawal and confirms it by email', async () => {
    expect(await site.visit('/withdraw')).toContain('data-shop-withdrawal');
    const ordered = await placed({ items: [[await product(1000), 1]] });
    const send = (email: string) => newVisitor()('POST', '/withdrawals', { number: ordered.order.number, email, name: 'Bea Buyer' });
    expect((await send('other@example.test')).status).toBe(404);
    expect((await send('Buyer@example.test')).status).toBe(200);
    const after = await detailOf(ordered.order.number);
    expect(after.order.attention).toContain('withdrew');
    expect(after.history.at(-1)!.type).toBe('withdrawal');
    expect((await emails()).some((one) => one.subject === `Order ${ordered.order.number}: we received your withdrawal`)).toBe(true);
  });
});

describe('reports', () => {
  it('sums the sales by time, product and country, for those who may see orders', async () => {
    for (const by of ['day', 'month', 'product', 'country']) {
      const rows = await admin<Array<{ key: string; gross: number }>>('GET', `/x/shop/reports?from=2000-01-01&to=2999-01-01&by=${by}`);
      expect(rows.length, by).toBeGreaterThan(0);
    }
    expect((await file('/reports?from=2000-01-01&to=2999-01-01', true)).statusCode).toBe(401);
    for (const url of ['/tax-rates', '/coupons', '/shipping-zones']) expect((await file(url, true)).statusCode).toBe(401);
  });
});
