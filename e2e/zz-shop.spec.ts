// The shop plugin in a real browser, against the built admin. Runs last, as it restarts the server.
// Needs `pnpm build` first, which also builds the ZIP of the plugin

import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { createHmac, randomUUID } from 'crypto';
import { createServer, type Server } from 'http';

const SITE = 'http://localhost:3100';
const ADMIN = `${SITE}/pp-admin`;
const API = `${ADMIN}/api`;
const USER = { username: 'e2e-admin', email: 'e2e@example.test', password: 'Test-Password-1' };

const STRIPE = 'http://127.0.0.1:3199';
const WEBHOOK_SECRET = 'whsec_e2e';

/** Stripe in test mode, on this machine: its payment page sends a signed webhook and comes back */
function mockStripe(): Server {
  const sessions = new Map<string, { params: URLSearchParams; status: string }>();
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => void (async () => {
      const [, first, second, third, id, action] = (request.url ?? '').split('/');
      const json = (data: object) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
      if (first === 'v1' && second === 'checkout' && third === 'sessions') {
        if (!id) {
          const created = `cs_test_${randomUUID()}`;
          sessions.set(created, { params: new URLSearchParams(body), status: 'open' });
          return json({ id: created, url: `${STRIPE}/pay/${created}` });
        }
        if (action === 'expire') sessions.get(id)!.status = 'expired';
        return json({ id, status: sessions.get(id)?.status });
      }
      if (first === 'v1' && second === 'refunds') return json({ id: 're_e2e' });
      const session = sessions.get(second!)!;
      const params = session.params;
      if (request.method === 'GET') {
        return response.writeHead(200, { 'Content-Type': 'text/html' }).end(
          `<h1>Test payment</h1><form method="post"><button>Pay now</button></form><a href="${params.get('cancel_url')}">Back to the shop</a>`);
      }
      let total = 0;
      for (let i = 0; params.has(`line_items[${i}][quantity]`); i++) {
        total += Number(params.get(`line_items[${i}][quantity]`)) * Number(params.get(`line_items[${i}][price_data][unit_amount]`));
      }
      const payload = JSON.stringify({
        id: `evt_${randomUUID()}`, type: 'checkout.session.completed',
        data: { object: { metadata: { order_id: params.get('metadata[order_id]') }, payment_status: 'paid', amount_total: total, currency: 'eur', payment_intent: 'pi_e2e' } },
      });
      const time = Math.floor(Date.now() / 1000);
      await fetch(`${API}/x/shop/webhooks/stripe`, {
        method: 'POST', body: payload,
        headers: { 'content-type': 'application/json', 'stripe-signature': `t=${time},v1=${createHmac('sha256', WEBHOOK_SECRET).update(`${time}.${payload}`).digest('hex')}` },
      });
      session.status = 'complete';
      return response.writeHead(303, { Location: params.get('success_url')! }).end();
    })());
  });
  return server.listen(3199, '127.0.0.1');
}

let stripe: Server;
test.beforeAll(() => { stripe = mockStripe(); });
test.afterAll(() => { stripe.close(); });

test('switch the shop on, make a product with variants, and use it on the site', async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on('console', (message) => { if (message.text().includes('Content Security Policy')) problems.push(message.text()); });
  page.on('pageerror', (error) => problems.push(error.message));

  const { data } = await (await page.request.get(`${API}/auth/setup-status`)).json();
  if (!data.setupComplete) await page.request.post(`${API}/auth/register`, { data: { ...USER, setupToken: 'e2e-setup-token' } });
  expect((await page.request.post(`${API}/auth/login`, { data: { identifier: USER.username, password: USER.password } })).ok()).toBe(true);

  await page.goto(`${ADMIN}/plugins`);
  await page.getByRole('button', { name: 'Install plugin' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('ZIP file').setInputFiles({ name: 'shop.zip', mimeType: 'application/zip', buffer: readFileSync(`plugins/shop/shop-${(JSON.parse(readFileSync('plugins/shop/plugin.json', 'utf8')) as { version: string }).version}.zip`) });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByLabel('I trust this plugin and its author').check();
  await dialog.getByRole('button', { name: 'Install' }).click();
  await page.getByRole('switch', { name: 'Activate Shop' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByRole('group', { name: 'Shop' }).getByText('Active', { exact: true })).toBeVisible({ timeout: 60_000 });

  // A product, and its variants below the form
  const created = await page.request.post(`${API}/entries`, { data: { type: 'product', title: 'E2E Mug', published: true } });
  expect(created.status()).toBe(201);
  const { entry } = (await created.json()).data;
  await page.goto(`${ADMIN}/content/product/${entry.id}`);
  const panel = page.getByRole('region', { name: 'Variants, stock and shipping' });
  await panel.getByRole('button', { name: 'Add option' }).click();
  await panel.getByLabel('Option 1 name').fill('Colour');
  await panel.getByLabel('Option 1 values').fill('Red, Blue');
  await panel.getByRole('button', { name: 'Create variants' }).click();
  await panel.getByRole('group', { name: 'Colour: Red' }).getByLabel('Price (EUR)').fill('9,50');
  await panel.getByRole('group', { name: 'Colour: Blue' }).getByLabel('Price (EUR)').fill('12');
  await panel.getByRole('button', { name: 'Save variants' }).click();
  await expect(page.getByText('Variants saved')).toBeVisible();

  // The public page: the choice changes price and address without loading again
  await page.goto(`${SITE}${entry.path}`);
  await expect(page.locator('[data-shop="price"]')).toHaveText('€9.50');
  await page.getByLabel('Variant').selectOption({ label: 'Colour: Blue' });
  await expect(page.locator('[data-shop="price"]')).toHaveText('€12.00');
  await expect(page).toHaveURL(/\?variant=/);
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeEnabled();

  await page.goto(`${ADMIN}/ext/shop`);
  await page.getByLabel('Price of E2E Mug, Colour: Red').fill('10');
  await page.getByLabel('Stock of E2E Mug, Colour: Red').fill('4');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Price of E2E Mug, Colour: Red')).toHaveValue('10.00');

  await page.goto(`${ADMIN}/ext/shop/import`);
  await page.getByLabel('CSV file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from('title,price\nImported cup,3') });
  await page.getByRole('button', { name: 'Test run' }).click();
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('Products: 1 new');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Report' })).toContainText('Imported');

  await page.goto(`${ADMIN}/ext/shop/settings`);
  await page.getByLabel(/^Way of writing prices/).fill('de-DE');
  await page.getByLabel('Flat rate amount').fill('4,90');
  // What an invoice needs
  await page.getByLabel('Name of your business').fill('E2E GmbH');
  await page.getByLabel('Street and number').fill('Weg 1');
  await page.getByLabel('Postcode').fill('10115');
  await page.getByLabel('City').fill('Berlin');
  await page.getByLabel('VAT ID', { exact: true }).fill('DE123456789');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByLabel('Secret key').fill('sk_test_e2e');
  await page.getByLabel('Signing secret of the webhook').fill(WEBHOOK_SECRET);
  await page.getByRole('button', { name: 'Save keys' }).click();
  await expect(page.getByRole('button', { name: 'Remove keys' })).toBeVisible();

  await page.goto(`${ADMIN}/ext/shop/pricing`);
  const rates = page.getByRole('region', { name: 'Tax rates' });
  await rates.getByRole('button', { name: 'Add rate' }).click();
  await rates.getByLabel('Country 1').fill('de');
  await rates.getByLabel('Rate 1').fill('19');
  await rates.getByLabel('Valid from 1').fill('2021-01-01');
  await rates.getByRole('button', { name: 'Save rates' }).click();
  await expect(page.getByText('Rates saved')).toBeVisible();
  const coupons = page.getByRole('region', { name: 'Coupons' });
  await coupons.getByLabel('Code').fill('one-euro');
  await coupons.getByLabel('Kind').selectOption('fixed');
  await coupons.getByLabel('Percent or amount').fill('1,00');
  await coupons.getByRole('button', { name: 'Save coupon' }).click();
  await expect(coupons.getByText('ONE-EURO', { exact: true })).toBeVisible();

  await page.goto(`${SITE}/products`);
  await expect(page.getByText('E2E Mug')).toBeVisible();

  // Cart, checkout, payment at Stripe and back
  await page.goto(`${SITE}${entry.path}`);
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added to the cart' })).toBeVisible();
  await page.goto(`${SITE}/cart`);
  await expect(page.getByRole('spinbutton', { name: 'Quantity E2E Mug (Colour: Red)' })).toHaveValue('1');
  await page.getByRole('link', { name: 'Go to checkout' }).click();
  const fill = async () => {
    await page.getByRole('textbox', { name: 'Email' }).fill('buyer@example.test');
    await page.getByRole('textbox', { name: 'Full name' }).fill('Bea Buyer');
    await page.getByRole('textbox', { name: 'Street and number' }).fill('Main Street 1');
    await page.getByRole('textbox', { name: 'Postcode' }).fill('12345');
    await page.getByRole('textbox', { name: 'City' }).fill('Town');
    await page.getByRole('textbox', { name: /^Country code/ }).fill('DE');
  };
  await fill();
  await expect(page.locator('.pp-shop-grand')).toHaveText('14,90 €');
  await expect(page.getByText('incl. 19% VAT').first()).toBeVisible();
  await page.getByLabel('Coupon code (optional)').fill('one-euro');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.pp-shop-grand')).toHaveText('13,90 €');
  await page.getByLabel('Coupon code (optional)').fill('');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.pp-shop-grand')).toHaveText('14,90 €');

  // Cancelled at Stripe: the cart is still there
  await page.getByRole('button', { name: 'Order with obligation to pay' }).click();
  await page.getByRole('link', { name: 'Back to the shop' }).click();
  await expect(page.getByRole('alert')).toContainText('cancelled');
  await fill();
  await page.getByRole('button', { name: 'Order with obligation to pay' }).click();
  await page.getByRole('button', { name: 'Pay now' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you for your order' })).toBeVisible();
  await expect(page.getByText('Status: Paid')).toBeVisible();

  // The small cart in a header
  const node = (type: string, extra: object) => ({ type: { resolvedName: type }, props: {}, displayName: type, custom: {}, hidden: false, linkedNodes: {}, nodes: [], ...extra });
  expect((await page.request.post(`${API}/pages`, { data: { title: 'Small cart', slug: 'small-cart', published: true, contentJson: {
    ROOT: node('Container', { isCanvas: true, nodes: ['mini'] }), mini: node('shop/mini-cart', { isCanvas: false, parent: 'ROOT' }),
  } } })).status()).toBe(201);
  await page.goto(`${SITE}/small-cart`);
  await page.getByRole('button', { name: 'Cart (0)' }).click();
  await expect(page.getByRole('dialog').getByText('Your cart is empty.')).toBeVisible();

  // The order in the admin
  await page.goto(`${ADMIN}/ext/shop/orders`);
  await page.getByLabel('Status').selectOption('paid');
  // The unfiltered list may still be shown for a moment
  await expect(page.getByRole('button', { name: /^Order \d+$/ })).toHaveCount(1);
  await page.getByRole('button', { name: /^Order \d+$/ }).click();
  await expect(page.getByRole('region', { name: 'History' })).toContainText('Paid, as the payment provider says');
  const invoices = page.getByRole('region', { name: 'Invoices' });
  await expect(invoices).toContainText('Invoice INV-00001');
  const download = page.waitForEvent('download');
  await invoices.getByRole('link', { name: 'PDF' }).click();
  expect((await download).suggestedFilename()).toBe('INV-00001.pdf');
  await page.getByLabel('Tracking number').fill('TRACK-42');
  await page.getByRole('button', { name: 'Add parcel' }).click();
  await expect(page.getByRole('region', { name: 'Parcels' })).toContainText('TRACK-42');
  await page.getByRole('button', { name: 'Mark as shipped' }).click();
  await expect(page.getByRole('region', { name: 'History' })).toContainText('Changed by hand');
  const number = (await page.getByRole('heading', { name: /^Order \d+$/ }).innerText()).replace(/\D/g, '');

  await page.getByRole('region', { name: 'Refund' }).getByLabel('Refund amount').fill('2,00');
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('region', { name: 'Refund' }).getByRole('button', { name: 'Refund' }).click();
  await expect(invoices).toContainText('Correction INV-00002');

  await page.goto(`${ADMIN}/ext/shop/reports`);
  await expect(page.getByRole('cell', { name: '€14.90' })).toBeVisible();

  // Withdrawing from the public page
  await page.goto(`${SITE}/withdraw`);
  await page.getByLabel('Order number').fill(number);
  await page.getByLabel('Email of the order').fill('buyer@example.test');
  await page.getByLabel('Your name').fill('Bea Buyer');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await expect(page.getByRole('status')).toContainText('We received your withdrawal');
  expect(problems).toEqual([]);
});
