// The shop plugin, built from its sources and run in a real PagePress: products and variants, stock,
// the public pages, filters, hooks, import and export

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { build } from '@pagepress/cli';
import { createTestSite, type TestSite } from './site.js';
import { loginAs, type TestSession } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepress-shop-'));
let site: TestSite;
let editor: TestSession;

interface Variant { id: string; sku: string | null; price: number; stock: number; options: Record<string, string>; trackStock: boolean }
interface Report { created: number; updated: number; unchanged: number; failed: number; errors: unknown[] }

async function call<T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object): Promise<T> {
  const response = await site.request(method, url, payload);
  expect(response.status, `${url}: ${response.error}`).toBeLessThan(300);
  return response.data as T;
}

const productTotal = async () => (await call<{ pagination: { total: number } }>('GET', '/entries?type=product&limit=1')).pagination.total;
const importCsv = (csv: string, dryRun = false) => call<Report>('POST', '/x/shop/import', { csv, dryRun });
const variantsOf = async (id: string) => (await call<{ variants: Variant[] }>('GET', `/x/shop/products/${id}`)).variants;

async function createProduct(title: string, data: object = {}) {
  return (await call<{ entry: { id: string; path: string } }>('POST', '/entries', { type: 'product', title, data, published: true })).entry;
}

const variant = (options: Record<string, string>, price: number, extra: object = {}) => ({
  sku: null, price, comparePrice: null, taxClass: 'standard', weight: null, trackStock: false, options, image: '', active: true, ...extra,
});
const saveVariants = (id: string, variants: object[], options: object[] = []) =>
  call<{ variants: Variant[] }>('PUT', `/x/shop/products/${id}`, { options, length: null, width: null, height: null, variants });

beforeAll(async () => {
  const folders = [];
  for (const [name, from] of [['shop', 'plugins/shop'], ['role-discount', 'examples/plugins/role-discount']] as const) {
    const folder = path.join(work, name);
    fs.cpSync(path.join(ROOT, from), folder, { recursive: true, filter: (source) => !/node_modules|dist|\.zip$/.test(path.relative(ROOT, source)) });
    // Its own packages, which the build bundles
    const modules = path.join(ROOT, from, 'node_modules');
    if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(folder, 'node_modules'), 'junction');
    await build(folder);
    folders.push(folder);
  }
  site = await createTestSite({ plugins: folders });
  editor = await loginAs(site.app, 'editor');
  await call('PUT', '/settings', { siteUrl: 'https://shop.test' });
}, 120_000);

afterAll(async () => {
  await site.close();
  fs.rmSync(work, { recursive: true, force: true });
});

describe('products', () => {
  let shirt: { id: string; path: string };
  let small: Variant;
  let large: Variant;

  beforeAll(async () => {
    shirt = await createProduct('Shirt', { summary: 'A <b>soft</b> shirt', image: '/uploads/shirt.png', description: '<p>Cotton</p>' });
  });

  it('has templates, and permissions of its own that editors lack', async () => {
    const { templates } = await call<{ templates: Array<{ title: string; templateType: string }> }>('GET', '/templates?limit=50');
    expect(templates.map((one) => `${one.title}:${one.templateType}`)).toEqual(expect.arrayContaining(['Product:single', 'Products:archive']));
    const response = await site.app.inject({ url: '/pp-admin/api/x/shop/products', cookies: editor.cookies });
    expect(response.statusCode).toBe(403);
    expect((await site.app.inject({ url: '/pp-admin/api/x/shop/export' })).statusCode).toBe(401);
  });

  it('every product has a variant, also a new and simple one', async () => {
    expect(await variantsOf(shirt.id)).toMatchObject([{ price: 0, options: {}, trackStock: false }]);
  });

  it('changing the variant changes price, picture, stock and address', async () => {
    const saved = await saveVariants(shirt.id, [
      variant({ Size: 'S' }, 1999, { sku: 'SHIRT-S', trackStock: true, image: '/uploads/small.png' }),
      variant({ Size: 'L' }, 2499, { sku: 'SHIRT-L', comparePrice: 2999, trackStock: true, image: '/uploads/large.png' }),
    ], [{ name: 'Size', values: ['S', 'L'] }]);
    [small, large] = saved.variants as [Variant, Variant];
    await call('POST', `/x/shop/variants/${small.id}/stock`, { mode: 'set', quantity: 3 });

    const first = await site.visit(shirt.path);
    expect(first).toContain('€19.99');
    expect(first).toContain('In stock');
    expect(first).toContain('src="/uploads/small.png"');
    expect(first).toContain('data-purchasable="true"');
    expect(first).toContain('history.replaceState');

    const second = await site.visit(`${shirt.path}?variant=${large.id}`);
    expect(second).toContain('>€24.99<');
    expect(second).toContain('>€29.99</s>');
    expect(second).toContain('>Out of stock</p>');
    expect(second).toContain('src="/uploads/large.png"');
    expect(second).toContain('<link rel="canonical" href="https://shop.test/products/shirt" />');
  });

  it('has structured data with price and availability', async () => {
    const html = await site.visit(shirt.path);
    const data = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)]
      .map((match) => JSON.parse(match[1]!) as Record<string, unknown>).find((one) => one['@type'] === 'Product')!;
    expect(data).toMatchObject({
      name: 'Shirt',
      offers: { '@type': 'AggregateOffer', lowPrice: '19.99', highPrice: '24.99', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' },
    });
  });

  it('explains every change of the stock', async () => {
    await call('POST', `/x/shop/variants/${small.id}/stock`, { mode: 'add', quantity: -1, reason: 'Broken' });
    await call('POST', `/x/shop/variants/${small.id}/stock`, { mode: 'set', quantity: 2 });
    const history = await call<Array<{ delta: number; reason: string; userName: string }>>('GET', `/x/shop/variants/${small.id}/movements`);
    expect(history.map((one) => [one.delta, one.reason])).toEqual([[-1, 'Broken'], [3, 'Changed by hand']]);
    expect(history[0]!.userName).toBeTruthy();
    expect((await variantsOf(shirt.id))[0]!.stock).toBe(2);
  });

  it('refuses a double SKU and a wrong price', async () => {
    const other = await createProduct('Other');
    const body = { options: [], length: null, width: null, height: null };
    const taken = await site.request('PUT', `/x/shop/products/${other.id}`, { ...body, variants: [variant({}, 1, { sku: 'SHIRT-S' })] });
    expect([taken.status, taken.error]).toEqual([400, 'The SKU "SHIRT-S" belongs to another product']);
    expect((await site.request('PUT', `/x/shop/products/${other.id}`, { ...body, variants: [variant({}, 1.5)] })).status).toBe(400);
  });

  it('changes many at once in the table', async () => {
    await call('PUT', '/x/shop/products', { variants: [{ id: large.id, price: 2599, stock: 7 }], products: [] });
    expect((await variantsOf(shirt.id))[1]).toMatchObject({ price: 2599, stock: 7 });
  });

  it('gives a role its price through the hook, and keeps that page out of caches', async () => {
    const own = await site.app.inject({ url: shirt.path, cookies: editor.cookies });
    expect(own.body).toContain('>€17.99<');
    expect(own.headers['cache-control']).toBe('private, no-store');
    const guest = await site.app.inject({ url: shirt.path });
    expect(guest.body).toContain('>€19.99<');
    expect(guest.headers['cache-control']).toBe('no-cache');
  });
});

describe('import and export', () => {
  const rows = Array.from({ length: 1000 }, (_v, i) => `Item ${i},publish,ITEM-${i},${(i % 100) + 1}.50,5,Group ${i % 4}`);
  const csv = ['title,status,sku,price,stock,categories', ...rows].join('\n');
  let before: number;

  it('tests a file without changing anything', async () => {
    before = await productTotal();
    expect(await importCsv(csv, true)).toMatchObject({ created: 1000, updated: 0, failed: 0 });
    expect(await productTotal()).toBe(before);
  });

  it('imports 1,000 products twice without duplicates', async () => {
    expect(await importCsv(csv)).toMatchObject({ created: 1000, failed: 0 });
    expect(await importCsv(csv)).toMatchObject({ created: 0, updated: 0, unchanged: 1000, failed: 0 });
    expect(await productTotal()).toBe(before + 1000);
  }, 300_000);

  it('exports what it can import again', async () => {
    const { csv: exported } = await call<{ csv: string }>('GET', '/x/shop/export');
    expect(await importCsv(exported, true)).toMatchObject({ created: 0, updated: 0, failed: 0 });
  }, 120_000);

  it('reports rows that are wrong and imports the rest', async () => {
    const report = await importCsv('title,sku,price\nGood,GOOD,1\nBad,BAD,cheap\n,NONE,2', true);
    expect(report).toMatchObject({ created: 1, failed: 2 });
    expect(report.errors).toEqual([{ row: 3, message: '"cheap" is not a price' }, { row: 4, message: 'The title is missing' }]);
  });

  it('takes files over 1 MB for the import only', async () => {
    const description = 'x'.repeat(1_200_000);
    expect(await importCsv(`title,description\nLarge,${description}`, true)).toMatchObject({ rows: 1 });
    const response = await site.request('PUT', '/x/shop/products', { variants: [], products: [], note: description });
    expect(response.status).toBe(413);
  });

  it('reads an export of WooCommerce', async () => {
    const woo = [
      'ID,Type,SKU,Name,Published,Description,"In stock?",Stock,"Weight (kg)","Sale price","Regular price",Categories,Images,Parent,"Attribute 1 name","Attribute 1 value(s)"',
      '10,variable,HOODIE,Hoodie,1,"<p>Warm</p>\\n",1,,,,,"Clothing > Hoodies",https://old.test/a.jpg,,Colour,"Red, Blue"',
      '11,variation,HOODIE-RED,Hoodie - Red,1,,1,4,0.5,39,49,,,id:10,Colour,Red',
      '12,variation,HOODIE-BLUE,Hoodie - Blue,1,,0,,0.5,,49,,,HOODIE,Colour,Blue',
    ].join('\n');
    expect(await importCsv(woo)).toMatchObject({ format: 'woocommerce', created: 1, failed: 0 });
    expect(await importCsv(woo)).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    const { entries } = await call<{ entries: Array<{ id: string; title: string }> }>('GET', '/entries?type=product&search=Hoodie');
    expect(entries).toHaveLength(1);
    expect(await variantsOf(entries[0]!.id)).toMatchObject([
      { sku: 'HOODIE-RED', price: 3900, comparePrice: 4900, stock: 4, weight: 500, options: { Colour: 'Red' } },
      { sku: 'HOODIE-BLUE', price: 4900, stock: 0, trackStock: true, options: { Colour: 'Blue' } },
    ]);
  });
});

describe('the catalog', () => {
  const titles = (html: string) => [...html.matchAll(/class="pp-shop-title">([^<]*)</g)].map((match) => match[1]);

  it('shows more than 500 products in pages', async () => {
    const html = await site.visit('/products');
    expect(titles(html)).toHaveLength(12);
    expect(html).toContain('pp-shop-filter');
    expect(html).toMatch(/1 \/ \d\d/);
  }, 60_000);

  it('filters by category, price, options and availability', async () => {
    expect(titles(await site.visit('/products?opt_Size=L'))).toEqual(['Shirt']);
    expect(titles(await site.visit('/products?opt_Colour=Blue'))).toEqual(['Hoodie']);
    expect(titles(await site.visit('/products?opt_Colour=Blue&in_stock=1'))).toEqual([]);
    expect(titles(await site.visit('/products?price_min=39&price_max=39'))).toEqual(['Hoodie']);
    const group = await site.visit('/products?term=group-1&price_max=2.50');
    expect(titles(group).sort()).toEqual(['Item 1', 'Item 101', 'Item 201', 'Item 301', 'Item 401', 'Item 501', 'Item 601', 'Item 701', 'Item 801', 'Item 901']);
    expect(titles(await site.visit('/products/product-category/hoodies'))).toEqual(['Hoodie']);
  }, 60_000);

  it('shows related products of the same category', async () => {
    const html = await site.visit('/products/item-1');
    expect(html).toContain('Related products');
    expect(titles(html)).toHaveLength(4);
  });
});
