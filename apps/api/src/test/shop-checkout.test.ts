// Cart, checkout and orders of the shop plugin, run in a real PagePress. Stripe is a local mock:
// no request leaves the machine

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { createHmac, randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import { build } from '@pagepress/cli';
import { createTestSite, type TestSite } from './site.js';
import { loginAs, logIn } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepress-checkout-'));
const WEBHOOK_SECRET = 'whsec_test_secret';
let site: TestSite;
let mock: http.Server;

interface MockSession { status: 'open' | 'complete' | 'expired'; params: URLSearchParams }
const sessions = new Map<string, MockSession>();
const refunds: URLSearchParams[] = [];
let stripeDown = false;

function startMock(): Promise<string> {
  mock = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const send = (status: number, data: object) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(data));
      };
      if (stripeDown) return send(500, { error: { message: 'down' } });
      const params = new URLSearchParams(body);
      const [, , , , id, action] = (request.url ?? '').split('/');
      if (request.url === '/v1/refunds') {
        refunds.push(params);
        return send(200, { id: 're_1' });
      }
      if (request.method === 'POST' && !id) {
        const key = `cs_${String(request.headers['idempotency-key'])}`;
        if (!sessions.has(key)) sessions.set(key, { status: 'open', params });
        return send(200, { id: key, url: `https://stripe.invalid/pay/${key}` });
      }
      const session = sessions.get(id!);
      if (!session) return send(404, { error: { message: 'No such session' } });
      if (action === 'expire') {
        if (session.status !== 'open') return send(400, { error: { message: 'Only open sessions can be expired' } });
        session.status = 'expired';
      }
      return send(200, { id, status: session.status });
    });
  });
  return new Promise((resolve) => mock.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(mock.address() as { port: number }).port}`)));
}

type Cookies = Record<string, string>;
interface Answer<T> { status: number; data: T; error?: string }

/** A visitor with a cookie jar of their own */
function visitor(ip = '10.0.0.1') {
  const cookies: Cookies = {};
  return async <T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object): Promise<Answer<T>> => {
    const response = await site.app.inject({
      method, url: `/pp-admin/api/x/shop${url}`, cookies, remoteAddress: ip, ...(payload ? { payload } : {}),
    });
    for (const cookie of response.cookies) cookies[cookie.name] = cookie.value;
    const body = response.json() as { data: T; error?: string };
    return { status: response.statusCode, data: body.data, error: body.error };
  };
}
type Visitor = ReturnType<typeof visitor>;
let address = 0;
const newVisitor = () => visitor(`10.1.0.${++address}`);

async function admin<T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object): Promise<T> {
  const response = await site.request(method, url, payload);
  expect(response.status, `${url}: ${response.error}`).toBeLessThan(300);
  return response.data as T;
}

interface Product { id: string; variantId: string }
async function product(price: number, stock?: number): Promise<Product> {
  const { entry } = await admin<{ entry: { id: string } }>('POST', '/entries', { type: 'product', title: `Item ${randomUUID().slice(0, 6)}`, published: true });
  const saved = await admin<{ variants: Array<{ id: string }> }>('PUT', `/x/shop/products/${entry.id}`, {
    options: [], length: null, width: null, height: null,
    variants: [{ sku: null, price, comparePrice: null, taxClass: 'standard', weight: null, trackStock: stock !== undefined, options: {}, image: '', active: true }],
  });
  const variantId = saved.variants[0]!.id;
  if (stock !== undefined) await admin('POST', `/x/shop/variants/${variantId}/stock`, { mode: 'set', quantity: stock });
  return { id: entry.id, variantId };
}
const stockOf = async (item: Product) => (await admin<{ variants: Array<{ stock: number }> }>('GET', `/x/shop/products/${item.id}`)).variants[0]!.stock;

interface Summary { total: number; count: number; changes: string[]; canOrder: boolean; lines: Array<{ quantity: number; unitPrice: number; available: boolean }> }
interface Placed { token: string; number: number; redirect: string | null }

const put = (who: Visitor, item: Product, quantity = 1) => who('POST', '/cart/items', { productId: item.id, variantId: item.variantId, quantity });
const orderBody = (total: number, extra: object = {}) => ({
  key: randomUUID(), email: 'buyer@example.test', name: 'Bea Buyer', address: { street: 'Main St 1', zip: '12345', city: 'Town', country: 'de' },
  shipping: 'flat', payment: 'stripe', seenTotal: total, ...extra,
});
async function buy(item: Product, extra: object = {}, who = newVisitor()) {
  await put(who, item);
  const { data } = await who<Summary>('GET', '/cart');
  const body = orderBody(data.total, extra);
  const placed = await who<Placed>('POST', '/orders', body);
  expect(placed.status, placed.error).toBe(200);
  return { who, placed: placed.data, body, total: data.total };
}

interface Row { id: string; number: number; status: string; attention: string }
const orderOf = async (number: number) => (await admin<{ orders: Row[] }>('GET', `/x/shop/orders?search=${number}`)).orders.find((one) => one.number === number)!;
const detail = (id: string) => admin<{ order: { id: string; total: number }; history: Array<{ type: string; text: string }>; items: Array<{ unitPrice: number; title: string }> }>('GET', `/x/shop/orders/${id}`);
const sessionOf = (orderId: string) => sessions.get(`cs_checkout-${orderId}`)!;

async function webhook(type: string, object: object, options: { id?: string; secret?: string; time?: number } = {}) {
  const payload = JSON.stringify({ id: options.id ?? `evt_${randomUUID()}`, type, data: { object } });
  const time = options.time ?? Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', options.secret ?? WEBHOOK_SECRET).update(`${time}.${payload}`).digest('hex');
  return site.app.inject({
    method: 'POST', url: '/pp-admin/api/x/shop/webhooks/stripe', payload,
    headers: { 'content-type': 'application/json', 'stripe-signature': `t=${time},v1=${signature}` },
  });
}
const paidObject = (orderId: string, total: number) => ({
  metadata: { order_id: orderId }, payment_status: 'paid', amount_total: total, currency: 'eur', payment_intent: `pi_${orderId}`,
});

const emails = async () => {
  const { runDueJobs } = await import('../lib/jobs.js');
  await runDueJobs();
  const { db } = await import('../lib/db.js');
  const { emailLog } = await import('../lib/schema.js');
  return db.select().from(emailLog);
};
const subjects = async (number: number) => (await emails()).map((mail) => mail.subject).filter((subject) => subject.startsWith(`Order ${number}:`)).sort();

const settings = {
  currency: 'EUR', locale: 'en', pricesIncludeTax: true, weightUnit: 'g', sizeUnit: 'cm', language: 'en', buttonText: '', legalNotice: '',
  cartPath: '/cart', checkoutPath: '/checkout', termsPath: '/terms', withdrawalPath: '', privacyPath: '', flatRateEnabled: true,
  flatRate: 490, freeShippingFrom: 10_000, pickupEnabled: true, bankHolder: 'Shop Ltd', bankIban: 'DE00 1234', bankBic: '',
};

beforeAll(async () => {
  process.env.SHOP_STRIPE_API_BASE = await startMock();
  process.env.EMAIL_DELIVERY = 'capture';
  const folder = path.join(work, 'shop');
  fs.cpSync(path.join(ROOT, 'plugins/shop'), folder, { recursive: true, filter: (source) => !/node_modules|dist|\.zip$/.test(path.relative(ROOT, source)) });
  // Its own packages, which the build bundles
  fs.symlinkSync(path.join(ROOT, 'plugins/shop/node_modules'), path.join(folder, 'node_modules'), 'junction');
  await build(folder);
  site = await createTestSite({ plugins: [folder] });
  await admin('PUT', '/x/shop/settings', settings);
  await admin('PUT', '/x/shop/payment-keys', { secretKey: 'sk_test_mock', webhookSecret: WEBHOOK_SECRET });
}, 120_000);

afterAll(async () => {
  delete process.env.SHOP_STRIPE_API_BASE;
  await site.close();
  mock.close();
  fs.rmSync(work, { recursive: true, force: true });
});

describe('cart', () => {
  it('keeps the token in an HttpOnly cookie and calculates on the server', async () => {
    const item = await product(1000);
    const response = await site.app.inject({ method: 'POST', url: '/pp-admin/api/x/shop/cart/items', payload: { productId: item.id, variantId: item.variantId, quantity: 2 } });
    const cookie = response.cookies.find((one) => one.name === 'pp_shop_cart')!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', maxAge: 30 * 86_400 });

    const who = newVisitor();
    expect((await who<Summary>('GET', '/cart')).data).toMatchObject({ count: 0, canOrder: false });
    await put(who, item, 2);
    expect((await who('GET', '/cart/count')).data).toEqual({ count: 2 });
    expect((await who<Summary>('GET', '/cart?shipping=flat')).data.total).toBe(2490);
    expect((await who<Summary>('GET', '/cart?shipping=pickup')).data.total).toBe(2000);
    // A price sent along is refused
    const forged = await who('POST', '/cart/items', { productId: item.id, variantId: item.variantId, quantity: 1, price: 1 });
    expect(forged.status).toBe(400);
  });

  it('shows changed prices once and unavailable items', async () => {
    const item = await product(500, 5);
    const who = newVisitor();
    await put(who, item, 3);
    await admin('PUT', '/x/shop/products', { variants: [{ id: item.variantId, price: 600, stock: 2 }], products: [] });
    const changed = (await who<Summary>('GET', '/cart')).data;
    expect(changed.changes).toHaveLength(2);
    expect(changed.lines[0]).toMatchObject({ quantity: 2, unitPrice: 600 });
    expect((await who<Summary>('GET', '/cart')).data.changes).toEqual([]);
    await admin('PUT', '/x/shop/products', { variants: [], products: [{ id: item.id, published: false }] });
    const gone = (await who<Summary>('GET', '/cart')).data;
    expect(gone).toMatchObject({ canOrder: false, lines: [{ available: false }] });
  });

  it('serves cacheable cart and checkout pages with the required button text', async () => {
    const html = await site.visit('/checkout');
    expect(html).toContain('data-shop-checkout');
    expect(html).toContain('Order with obligation to pay');
    expect((await site.app.inject({ url: '/checkout' })).headers['cache-control']).toBe('no-cache');
    await admin('PUT', '/x/shop/settings', { ...settings, language: 'de' });
    expect(await site.visit('/checkout')).toContain('Zahlungspflichtig bestellen');
    await admin('PUT', '/x/shop/settings', settings);
    expect(await site.visit('/cart')).toContain('data-shop-cart');
  });
});

describe('ordering', () => {
  it('gives the last item to one of two customers', async () => {
    const item = await product(1000, 1);
    const [first, second] = [newVisitor(), newVisitor()];
    await put(first, item);
    await put(second, item);
    const answers = await Promise.all([first, second].map((who) => who<Placed>('POST', '/orders', orderBody(1490))));
    expect(answers.map((one) => one.status).sort()).toEqual([200, 409]);
    expect(answers.find((one) => one.status === 409)!.error).toMatch(/no longer available/);
    expect(await stockOf(item)).toBe(0);
  });

  it('makes one order from a double click, with numbers without gaps', async () => {
    const item = await product(1000, 10);
    const who = newVisitor();
    await put(who, item);
    const body = orderBody(1490);
    const both = await Promise.all([who<Placed>('POST', '/orders', body), who<Placed>('POST', '/orders', body)]);
    expect(both.map((one) => one.status)).toEqual([200, 200]);
    expect(both[0]!.data.number).toBe(both[1]!.data.number);
    expect(await stockOf(item)).toBe(9);
    const next = await buy(item);
    expect(next.placed.number).toBe(both[0]!.data.number + 1);
  });

  it('ignores a price from the browser and refuses another total', async () => {
    const item = await product(2000, 3);
    const who = newVisitor();
    await put(who, item);
    expect((await who('POST', '/orders', orderBody(2490, { total: 1 }))).status).toBe(400);
    expect((await who('POST', '/orders', orderBody(1))).status).toBe(409);
    expect(await stockOf(item)).toBe(3);
    const placed = await who<Placed>('POST', '/orders', orderBody(2490));
    const order = await orderOf(placed.data.number);
    expect((await detail(order.id)).order.total).toBe(2490);
    expect(sessionOf(order.id).params.get('line_items[0][price_data][unit_amount]')).toBe('2000');
    expect(sessionOf(order.id).params.get('line_items[1][price_data][unit_amount]')).toBe('490');
  });

  it('keeps the price of the order when the product changes later', async () => {
    const item = await product(700);
    const { placed } = await buy(item);
    await admin('PUT', '/x/shop/products', { variants: [{ id: item.variantId, price: 900 }], products: [] });
    expect((await detail((await orderOf(placed.number)).id)).items[0]!.unitPrice).toBe(700);
  });

  it('keeps the cart and releases the stock when the payment is cancelled', async () => {
    const item = await product(1000, 2);
    const { who, placed } = await buy(item);
    expect(await stockOf(item)).toBe(1);
    // Another visitor cannot cancel it
    expect((await newVisitor()('POST', '/orders/cancel', { token: placed.token })).data).toEqual({ cancelled: false });
    expect((await who('POST', '/orders/cancel', { token: placed.token })).data).toEqual({ cancelled: true });
    expect(await stockOf(item)).toBe(2);
    expect((await who<Summary>('GET', '/cart')).data.count).toBe(1);
    const order = await orderOf(placed.number);
    expect(order.status).toBe('cancelled');
    expect(sessionOf(order.id).status).toBe('expired');
    // Nothing was confirmed, so nothing is said to be cancelled
    expect(await subjects(placed.number)).toEqual([]);
  });

  it('releases a reservation after 30 minutes, unless it was paid', async () => {
    const item = await product(1000, 5);
    const unpaid = await buy(item);
    const paid = await buy(item);
    const paidOrder = await orderOf(paid.placed.number);
    sessionOf(paidOrder.id).status = 'complete';
    const { runDueJobs } = await import('../lib/jobs.js');
    await runDueJobs(new Date(Date.now() + 29 * 60_000));
    expect((await orderOf(unpaid.placed.number)).status).toBe('pending');
    await runDueJobs(new Date(Date.now() + 31 * 60_000));
    expect((await orderOf(unpaid.placed.number)).status).toBe('cancelled');
    expect((await orderOf(paid.placed.number)).status).toBe('pending');
    expect(await stockOf(item)).toBe(4);
  });

  it('cancels the order and keeps the stock when Stripe cannot be reached', async () => {
    const item = await product(1000, 2);
    const who = newVisitor();
    await put(who, item);
    stripeDown = true;
    const failed = await who('POST', '/orders', orderBody(1490));
    stripeDown = false;
    expect(failed.status).toBe(400);
    expect(failed.error).toMatch(/could not be started/);
    expect(await stockOf(item)).toBe(2);
    expect((await who<Summary>('GET', '/cart')).data.count).toBe(1);
  });

  it('lets a guard stop an order', async () => {
    const { hooks } = await import('../lib/hooks.js');
    const { HookAbort } = await import('@pagepress/plugin-sdk');
    const off = hooks.filters.on('shop.order.beforeCreate' as never, (() => { throw new HookAbort('Not to this address'); }) as never, { owner: 'test' });
    const item = await product(1000, 1);
    const who = newVisitor();
    await put(who, item);
    const answer = await who('POST', '/orders', orderBody(1490));
    off();
    expect([answer.status, answer.error]).toEqual([422, 'Not to this address']);
    expect(await stockOf(item)).toBe(1);
  });

  it('limits how many orders one address can place', async () => {
    const item = await product(100);
    const who = visitor('10.9.9.9');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      await put(who, item);
      statuses.push((await who('POST', '/orders', orderBody(590, { payment: 'bank' }))).status);
    }
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
  });
});

describe('webhooks', () => {
  it('refuses a wrong or old signature, then takes a payment once, also before the return page', async () => {
    const item = await product(1000, 3);
    const { who, placed, total } = await buy(item);
    const order = await orderOf(placed.number);
    const object = paidObject(order.id, total);
    expect((await webhook('checkout.session.completed', object, { secret: 'whsec_wrong' })).statusCode).toBe(400);
    expect((await webhook('checkout.session.completed', object, { time: Math.floor(Date.now() / 1000) - 3600 })).statusCode).toBe(400);
    expect((await orderOf(placed.number)).status).toBe('pending');
    // The return page alone changes nothing
    expect((await who<{ status: string }>('GET', `/orders/status?token=${placed.token}`)).data.status).toBe('pending');

    const both = await Promise.all([1, 2].map(() => webhook('checkout.session.completed', object, { id: 'evt_once' })));
    expect(both.map((one) => one.statusCode)).toEqual([200, 200]);
    expect((await webhook('checkout.session.completed', object, { id: 'evt_once' })).statusCode).toBe(200);
    expect((await who<{ status: string }>('GET', `/orders/status?token=${placed.token}`)).data.status).toBe('paid');
    expect((await detail(order.id)).history.filter((one) => one.type === 'paid')).toHaveLength(1);
    expect((await who<Summary>('GET', '/cart')).data.count).toBe(0);
    expect(await subjects(placed.number)).toEqual([`Order ${placed.number}: confirmation`, `Order ${placed.number}: payment received`]);
    // An expiry that arrives late changes nothing
    await webhook('checkout.session.expired', { metadata: { order_id: order.id } });
    expect((await orderOf(placed.number)).status).toBe('paid');
    expect(await stockOf(item)).toBe(2);
  });

  it('does not mark an order paid for another amount, and flags a payment after cancelling', async () => {
    const item = await product(1000, 3);
    const first = await buy(item);
    const order = await orderOf(first.placed.number);
    await webhook('checkout.session.completed', paidObject(order.id, 1));
    expect(await orderOf(first.placed.number)).toMatchObject({ status: 'pending', attention: expect.stringContaining('another amount') });

    const second = await buy(item);
    const cancelled = await orderOf(second.placed.number);
    await webhook('checkout.session.expired', { metadata: { order_id: cancelled.id } });
    await webhook('checkout.session.completed', paidObject(cancelled.id, second.total));
    expect(await orderOf(second.placed.number)).toMatchObject({ status: 'cancelled', attention: expect.stringContaining('Refund') });
  });

  it('takes a refund that arrives before the payment later', async () => {
    const item = await product(1000, 3);
    const { placed, total } = await buy(item);
    const order = await orderOf(placed.number);
    const refund = { metadata: { order_id: order.id }, amount: total, amount_refunded: total, currency: 'eur', payment_intent: `pi_${order.id}` };
    expect((await webhook('charge.refunded', refund, { id: 'evt_refund' })).statusCode).toBe(409);
    await webhook('checkout.session.completed', paidObject(order.id, total));
    expect((await webhook('charge.refunded', refund, { id: 'evt_refund' })).statusCode).toBe(200);
    expect((await orderOf(placed.number)).status).toBe('refunded');
    expect(await stockOf(item)).toBe(3);
  });
});

describe('managing orders', () => {
  it('marks a bank transfer as paid by hand, ships it and tells the customer', async () => {
    const item = await product(1000, 3);
    const { who, placed } = await buy(item, { payment: 'bank' });
    expect(placed.redirect).toBeNull();
    expect((await who<Summary>('GET', '/cart')).data.count).toBe(0);
    const shown = (await who<{ instructions: string[] }>('GET', `/orders/status?token=${placed.token}`)).data;
    expect(shown.instructions).toContain('IBAN: DE00 1234');
    expect(JSON.stringify(shown)).not.toContain('buyer@example.test');

    const { id } = await orderOf(placed.number);
    await admin('POST', `/x/shop/orders/${id}/status`, { status: 'paid' });
    await admin('POST', `/x/shop/orders/${id}/parcels`, { carrier: 'Post', tracking: 'TRACK-1' });
    await admin('POST', `/x/shop/orders/${id}/notes`, { text: 'Packed' });
    await admin('POST', `/x/shop/orders/${id}/status`, { status: 'shipped' });
    expect((await site.request('POST', `/x/shop/orders/${id}/status`, { status: 'pending' })).status).toBe(409);
    expect(await subjects(placed.number)).toEqual(['confirmation', 'on its way', 'payment received'].map((text) => `Order ${placed.number}: ${text}`));
    expect((await emails()).find((mail) => mail.subject === `Order ${placed.number}: on its way`)!.text).toContain('TRACK-1');
    expect((await detail(id)).history.map((one) => one.text)).toContain('Packed');
  });

  it('cancels by hand with the stock back and an email, and never twice', async () => {
    const item = await product(1000, 3);
    const { placed } = await buy(item, { payment: 'bank' });
    const { id } = await orderOf(placed.number);
    await admin('POST', `/x/shop/orders/${id}/status`, { status: 'cancelled' });
    expect((await site.request('POST', `/x/shop/orders/${id}/status`, { status: 'cancelled' })).status).toBe(409);
    expect(await stockOf(item)).toBe(3);
    expect(await subjects(placed.number)).toContain(`Order ${placed.number}: cancelled`);
  });

  it('never marks an online order as paid by hand, and refunds it through Stripe', async () => {
    const item = await product(1000, 3);
    const { placed, total } = await buy(item);
    const { id } = await orderOf(placed.number);
    expect((await site.request('POST', `/x/shop/orders/${id}/status`, { status: 'paid' })).status).toBe(400);
    await webhook('checkout.session.completed', paidObject(id, total));
    expect((await site.request('POST', `/x/shop/orders/${id}/status`, { status: 'cancelled' })).status).toBe(400);
    await admin('POST', `/x/shop/orders/${id}/refund`, {});
    expect(refunds.at(-1)!.get('payment_intent')).toBe(`pi_${id}`);
    expect((await orderOf(placed.number)).status).toBe('refunded');
    expect(await stockOf(item)).toBe(3);
  });

  it('protects orders, settings and keys', async () => {
    const editor = await loginAs(site.app, 'editor');
    for (const url of ['/orders', '/payment-keys']) {
      expect((await site.app.inject({ url: `/pp-admin/api/x/shop${url}`, cookies: editor.cookies })).statusCode).toBe(403);
      expect((await site.app.inject({ url: `/pp-admin/api/x/shop${url}` })).statusCode).toBe(401);
    }
    expect(await admin('GET', '/x/shop/payment-keys')).toEqual({ hasSecretKey: true, hasWebhookSecret: true });
    const { getClient } = await import('../lib/db.js');
    const stored = await getClient().execute('SELECT value FROM plg_shop_secrets');
    expect(JSON.stringify(stored.rows)).not.toContain('sk_test_mock');
  });
});

describe('publishing needs the publish permission', () => {
  it('in the table and in the import', async () => {
    const item = await product(1000);
    const editor = await loginAs(site.app, 'editor');
    const { role } = await admin<{ role: { id: string } }>('POST', '/roles', {
      name: 'Stock keeper', permissions: { 'shop.products.write': true, 'shop.products.read': true },
    });
    await admin('PUT', `/users/${editor.user.id}`, { roleId: role.id });
    const keeper = await logIn(site.app, editor.user);
    const as = (url: string, method: 'PUT' | 'POST', payload: object) =>
      site.app.inject({ method, url: `/pp-admin/api/x/shop${url}`, cookies: keeper.cookies, payload });

    expect((await as('/products', 'PUT', { variants: [{ id: item.variantId, price: 1100 }], products: [] })).statusCode).toBe(200);
    expect((await as('/products', 'PUT', { variants: [], products: [{ id: item.id, published: false }] })).statusCode).toBe(403);
    const imported = await as('/import', 'POST', { csv: 'title,status,price\nSneaky,publish,1\nDraft,draft,1', dryRun: false });
    expect(imported.json().data).toMatchObject({ created: 1, failed: 1 });
    const { entries } = await admin<{ entries: Array<{ title: string; published: boolean }> }>('GET', '/entries?type=product&search=Sneaky');
    expect(entries).toEqual([]);
    const { entry } = await admin<{ entry: { published: boolean } }>('GET', `/entries/${item.id}`);
    expect(entry.published).toBe(true);
  });
});

describe('the customer area', () => {
  const PASSWORD = 'Member-Password-1';
  const headers = { origin: 'http://localhost:80', 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
  const form = (url: string, values: Record<string, string>) =>
    site.app.inject({ method: 'POST', url, headers, payload: new URLSearchParams(values).toString() });

  it('links guest orders only once the email address is confirmed', async () => {
    const email = 'returning@example.test';
    const { placed } = await buy(await product(1200), { email, payment: 'bank' });
    await admin('PUT', '/members/settings', { registration: 'open', loginPath: '/pp-account/login', afterLoginPath: '/', profileFields: [] });
    await site.publishBlock('/my-orders', 'shop/account');
    await form('/pp-account/register', { name: 'Ret', email, password: PASSWORD });
    // Not confirmed: no login, so nothing to see
    expect((await form('/pp-account/login', { email, password: PASSWORD })).statusCode).toBe(401);
    await emails();
    const link = (await emails()).filter((mail) => mail.recipient === email).flatMap((mail) => mail.text?.match(/confirm\?token=(\w+)/) ?? [])[1]!;
    await form('/pp-account/confirm', { token: link });
    const login = await form('/pp-account/login', { email, password: PASSWORD });
    const cookies = { pagepress_member: login.cookies.find((cookie) => cookie.name === 'pagepress_member')!.value };

    const page = await site.app.inject({ url: '/my-orders', cookies });
    expect(page.body).toContain(`Order ${placed.number}`);
    expect(page.body).toContain('Main St 1');
    expect(page.headers['cache-control']).toBe('private, no-store');
    expect((await site.visit('/my-orders'))).not.toContain(`Order ${placed.number}`);
    // A member is no user of the shop's admin, and another address gets no invoice
    expect((await site.app.inject({ url: '/pp-admin/api/x/shop/orders', cookies })).statusCode).toBe(401);
    expect((await site.app.inject({ url: '/pp-admin/api/x/shop/account/invoices/unknown', cookies })).statusCode).toBe(404);
    expect((await site.app.inject({ url: '/pp-admin/api/x/shop/account/invoices/unknown' })).statusCode).toBe(404);
  });
});
