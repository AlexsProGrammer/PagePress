// Import and export of products as CSV, in the shop's own columns and from a WooCommerce export.
// An empty cell leaves what is stored; only the sale and former price can be emptied

import type { PluginContext, PluginEntry, PluginEntryInput } from '@pagepress/plugin-sdk';
import type { SafeUser } from './user.js';
import { amountText, decimalsOf, parseAmount } from './money.js';
import { choiceKey, combinations, type Choice, type ProductOption } from './options.js';
import { toBase } from './settings.js';
import { DELIVERIES, ShopError, type Delivery, type Store, type Variant, type VariantInput } from './store.js';

export const COLUMNS = [
  'slug', 'title', 'status', 'summary', 'description', 'categories', 'image', 'gallery', 'sku',
  'option1_name', 'option1_value', 'option2_name', 'option2_value', 'option3_name', 'option3_value',
  'price', 'compare_price', 'tax_class', 'shipping_class', 'delivery', 'weight_g', 'track_stock', 'stock', 'variant_image', 'active',
  'length_mm', 'width_mm', 'height_mm',
] as const;

export const MAX_IMPORT_ROWS = 10_000;
const TAXONOMY = 'product-category';

interface DraftVariant {
  row: number;
  sku: string | null;
  options: Choice;
  price?: number;
  comparePrice?: number | null;
  taxClass?: string;
  shippingClass?: string;
  delivery?: Delivery;
  weight?: number;
  trackStock?: boolean;
  stock?: number;
  image?: string;
  active?: boolean;
}

interface DraftProduct {
  row: number;
  title: string;
  slug: string;
  published?: boolean;
  data: Record<string, unknown>;
  categories?: string[];
  length?: number;
  width?: number;
  height?: number;
  variants: DraftVariant[];
  failed: boolean;
}

export interface ImportReport {
  dryRun: boolean;
  format: 'shop' | 'woocommerce';
  rows: number;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  errors: Array<{ row: number; message: string }>;
  warnings: string[];
}

export const slugify = (text: string) => text.toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 200) || 'product';

type Cells = Record<string, string>;

/** Spreadsheets are told to read a formula as text with a leading quote, which is taken away again */
const unquoted = (value: string) => (/^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value);

const yes = (value: string) => ['1', 'true', 'yes'].includes(value.toLowerCase());
const split = (value: string, separator: string) => value.split(separator).map((one) => one.trim()).filter(Boolean);

class Reader {
  errors: ImportReport['errors'] = [];
  constructor(private decimals: number) {}

  fail(product: DraftProduct, row: number, message: string): void {
    product.failed = true;
    this.errors.push({ row, message });
  }

  price(product: DraftProduct, row: number, value: string): number | undefined {
    if (!value) return undefined;
    const amount = parseAmount(value, this.decimals);
    if (amount === null) this.fail(product, row, `"${value}" is not a price`);
    return amount ?? undefined;
  }

  whole(product: DraftProduct, row: number, value: string, what: string, factor = 1): number | undefined {
    if (!value) return undefined;
    const number = Number(value.replace(',', '.'));
    if (!Number.isFinite(number) || Math.abs(number) > 1e9) {
      this.fail(product, row, `"${value}" is not a ${what}`);
      return undefined;
    }
    return toBase(number, factor);
  }
}

const product = (row: number, title: string, slug: string): DraftProduct =>
  ({ row, title, slug, data: {}, variants: [], failed: false });

/** Each row is one variant. Rows with the same address name (or title) are one product */
function readOwn(rows: Array<[number, Cells]>, read: Reader): DraftProduct[] {
  const found = new Map<string, DraftProduct>();
  for (const [row, cells] of rows) {
    const slug = slugify(cells.slug || cells.title || '');
    let one = found.get(slug);
    if (!one) {
      one = product(row, cells.title ?? '', slug);
      found.set(slug, one);
      if (!cells.title) read.fail(one, row, 'The title is missing');
    }
    for (const key of ['summary', 'description', 'image'] as const) if (cells[key]) one.data[key] ??= cells[key];
    if (cells.gallery) one.data.gallery ??= split(cells.gallery, '|');
    if (cells.categories) one.categories ??= split(cells.categories, '|');
    if (cells.status) one.published ??= cells.status.toLowerCase() === 'publish';
    one.length ??= read.whole(one, row, cells.length_mm ?? '', 'length');
    one.width ??= read.whole(one, row, cells.width_mm ?? '', 'width');
    one.height ??= read.whole(one, row, cells.height_mm ?? '', 'height');

    const options: Choice = {};
    for (const n of [1, 2, 3]) {
      const name = cells[`option${n}_name`];
      const value = cells[`option${n}_value`];
      if (name && value) options[name] = value;
    }
    one.variants.push({
      row,
      sku: cells.sku || null,
      options,
      price: read.price(one, row, cells.price ?? ''),
      comparePrice: 'compare_price' in cells ? read.price(one, row, cells.compare_price!) ?? null : undefined,
      taxClass: cells.tax_class || undefined,
      shippingClass: 'shipping_class' in cells ? cells.shipping_class : undefined,
      delivery: DELIVERIES.find((one) => one === cells.delivery),
      weight: read.whole(one, row, cells.weight_g ?? '', 'weight'),
      trackStock: cells.track_stock ? yes(cells.track_stock) : cells.stock ? true : undefined,
      stock: read.whole(one, row, cells.stock ?? '', 'number'),
      image: cells.variant_image || undefined,
      active: cells.active ? yes(cells.active) : undefined,
    });
  }
  return [...found.values()];
}

const WEIGHT_HEADERS: Record<string, number> = { 'Weight (kg)': 1000, 'Weight (g)': 1, 'Weight (lbs)': 453.59237, 'Weight (oz)': 28.349523 };
const SIZE_FACTORS: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };

function readWoo(rows: Array<[number, Cells]>, read: Reader, warnings: Set<string>): DraftProduct[] {
  const products: DraftProduct[] = [];
  /** By `id:<ID>` and by SKU, for the variations */
  const parents = new Map<string, DraftProduct>();

  const size = (one: DraftProduct, row: number, cells: Cells, name: string) => {
    const header = Object.keys(cells).find((key) => key.startsWith(`${name} (`));
    return header ? read.whole(one, row, cells[header]!, name.toLowerCase(), SIZE_FACTORS[header.slice(name.length + 2, -1)] ?? 10) : undefined;
  };
  const html = (value: string) => value.replace(/\\n/g, '\n');
  const images = (value: string) => split(value, ',');

  const variant = (one: DraftProduct, row: number, cells: Cells): DraftVariant => {
    const regular = read.price(one, row, cells['Regular price'] ?? '');
    const sale = read.price(one, row, cells['Sale price'] ?? '');
    const weight = Object.keys(WEIGHT_HEADERS).find((key) => cells[key]);
    const stock = read.whole(one, row, cells.Stock ?? '', 'number');
    const out = cells['In stock?'] === '0';
    const options: Choice = {};
    if (cells.Type?.toLowerCase().includes('variation')) {
      for (let n = 1; cells[`Attribute ${n} name`] !== undefined; n++) {
        const name = cells[`Attribute ${n} name`];
        const value = split(cells[`Attribute ${n} value(s)`] ?? '', ',')[0];
        if (name && value) options[name] = value;
      }
    }
    return {
      row,
      sku: cells.SKU || null,
      options,
      price: sale ?? regular,
      comparePrice: sale !== undefined && regular !== undefined ? regular : null,
      taxClass: cells['Tax class'] && cells['Tax class'] !== 'parent' ? cells['Tax class'] : undefined,
      weight: weight ? read.whole(one, row, cells[weight]!, 'weight', WEIGHT_HEADERS[weight]) : undefined,
      trackStock: stock !== undefined || out,
      stock: stock ?? (out ? 0 : undefined),
    };
  };

  const isVariation = ([, cells]: [number, Cells]) => cells.Type?.toLowerCase().includes('variation');
  for (const [row, cells] of rows.filter((entry) => !isVariation(entry))) {
    const type = (cells.Type ?? 'simple').split(',')[0]!.trim().toLowerCase();
    const one = product(row, cells.Name ?? '', slugify(cells.Name ?? ''));
    products.push(one);
    if (!cells.Name) read.fail(one, row, 'The name is missing');
    if (!['simple', 'variable'].includes(type)) read.fail(one, row, `Products of the type "${type}" are not supported`);
    if (cells.Description) one.data.description = html(cells.Description);
    if (cells['Short description']) one.data.summary = html(cells['Short description']).replace(/<[^>]*>/g, '').trim();
    const [image, ...gallery] = images(cells.Images ?? '');
    if (image) one.data.image = image;
    if (gallery.length) one.data.gallery = gallery;
    if (cells.Categories) {
      if (cells.Categories.includes('>')) warnings.add('Subcategories are imported as categories of their own, without their parent');
      one.categories = [...new Set(split(cells.Categories, ',').map((path) => split(path, '>').pop()!).filter(Boolean))];
    }
    if (cells.Published !== undefined && cells.Published !== '') one.published = cells.Published === '1';
    one.length = size(one, row, cells, 'Length');
    one.width = size(one, row, cells, 'Width');
    one.height = size(one, row, cells, 'Height');
    if (type === 'variable') {
      if (cells.ID) parents.set(`id:${cells.ID}`, one);
      if (cells.SKU) parents.set(cells.SKU, one);
    } else one.variants.push(variant(one, row, cells));
  }
  for (const [row, cells] of rows.filter(isVariation)) {
    const parent = parents.get(cells.Parent ?? '');
    if (!parent) {
      read.errors.push({ row, message: `The parent "${cells.Parent ?? ''}" of this variation is not in the file` });
      continue;
    }
    parent.variants.push(variant(parent, row, cells));
  }
  for (const one of products) if (!one.variants.length) read.fail(one, one.row, 'This variable product has no variations in the file');
  if (products.some((one) => one.data.image)) warnings.add('Pictures are not downloaded: they stay at their addresses on the old site');
  return products;
}

/** The options of a product from the choices of its variants, keeping the order that is stored */
function optionsOf(stored: ProductOption[], choices: Choice[]): ProductOption[] {
  const found = new Map(stored.map((option) => [option.name, new Set(option.values)]));
  for (const choice of choices) {
    for (const [name, value] of Object.entries(choice)) found.set(name, (found.get(name) ?? new Set()).add(value));
  }
  return [...found].map(([name, values]) => ({ name, values: [...values].filter((value) => choices.some((c) => c[name] === value)) }))
    .filter((option) => option.values.length);
}

const EMPTY_VARIANT: Omit<VariantInput, 'sku' | 'options'> = {
  price: 0, comparePrice: null, taxClass: 'standard', weight: null, trackStock: false, image: '', active: true,
  shippingClass: '', delivery: 'shipping',
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const inputOf = (variant: Variant): VariantInput => ({
  id: variant.id, sku: variant.sku, price: variant.price, comparePrice: variant.comparePrice, taxClass: variant.taxClass,
  weight: variant.weight, trackStock: variant.trackStock, options: variant.options, image: variant.image, active: variant.active,
  shippingClass: variant.shippingClass, delivery: variant.delivery,
});

export function createCsv(pp: PluginContext, store: Store, currency: () => Promise<string>) {
  const csv = pp.libs.csv;

  async function importCsv(user: SafeUser, text: string, dryRun: boolean, canPublish = false): Promise<ImportReport> {
    const table = csv.parse(text);
    const header = (table[0] ?? []).map((name) => name.trim());
    const rows: Array<[number, Cells]> = table.slice(1).flatMap((line, index) => (line.some((cell) => cell.trim())
      ? [[index + 2, Object.fromEntries(header.map((name, column) => [name, unquoted((line[column] ?? '').trim())]))] as [number, Cells]]
      : []));
    const woo = header.includes('Type') && header.includes('Regular price');
    if (!woo && !header.includes('title')) throw new ShopError('The first line needs the column "title", or be a WooCommerce export');
    if (rows.length > MAX_IMPORT_ROWS) throw new ShopError(`At most ${MAX_IMPORT_ROWS} rows at once`);

    const read = new Reader(decimalsOf(await currency()));
    const warnings = new Set<string>();
    const drafts = woo ? readWoo(rows, read, warnings) : readOwn(rows, read);
    const report: ImportReport = {
      dryRun, format: woo ? 'woocommerce' : 'shop', rows: rows.length, created: 0, updated: 0, unchanged: 0, failed: 0,
      errors: read.errors, warnings: [],
    };

    const existing = (await pp.content.find({ type: 'product', drafts: true })).items;
    const bySlug = new Map(existing.map((entry) => [entry.slug, entry]));
    const slugs = new Map<string, number>();
    const skus = new Set<string>();
    const claimed = new Set<string>();

    for (const draft of drafts) {
      // Products with the same name are told apart by their order, the same at every import
      const seen = (slugs.get(draft.slug) ?? 0) + 1;
      slugs.set(draft.slug, seen);
      if (seen > 1) draft.slug = `${draft.slug}-${seen}`;
      for (const variant of draft.variants) {
        if (variant.sku && skus.has(variant.sku)) read.fail(draft, variant.row, `The SKU "${variant.sku}" is in the file twice`);
        if (variant.sku) skus.add(variant.sku);
      }
      const keys = draft.variants.map((variant) => choiceKey(variant.options));
      if (new Set(keys).size !== keys.length) read.fail(draft, draft.row, 'Two variants have the same options');
      if (draft.failed) {
        report.failed++;
        continue;
      }
      try {
        const outcome = await apply(user, draft, await match(draft, bySlug, claimed, dryRun), dryRun, warnings, canPublish);
        report[outcome]++;
      } catch (error) {
        report.failed++;
        report.errors.push({ row: draft.row, message: error instanceof Error ? error.message : String(error) });
      }
    }
    report.errors.sort((a, b) => a.row - b.row);
    report.warnings = [...warnings];
    return report;
  }

  /** The product a draft is about: by its SKUs, and without any by its address name */
  async function match(draft: DraftProduct, bySlug: Map<string, PluginEntry>, claimed: Set<string>, dryRun: boolean) {
    const owners = new Set<string>();
    for (const { sku } of draft.variants) {
      const variant = sku ? await store.variantBySku(sku) : null;
      if (variant) owners.add(variant.productId);
    }
    if (owners.size > 1) throw new ShopError('The SKUs of these rows belong to different products');
    let found: PluginEntry | null = null;
    const [owner] = owners;
    if (owner) {
      found = await pp.content.get(owner);
      if (found?.trashed) throw new ShopError(`The product "${found.title}" with this SKU is in the trash`);
      if (!found && !dryRun) await store.forget(owner);
    } else {
      const candidate = bySlug.get(draft.slug);
      if (candidate) {
        const variants = (await store.variantsOf([candidate.id])).get(candidate.id) ?? [];
        // Two products may share a name. With SKUs on both sides they are different ones
        if (!draft.variants.some((one) => one.sku) || !variants.some((one) => one.sku)) found = candidate;
      }
    }
    if (found && claimed.has(found.id)) throw new ShopError(`Two products of the file are "${found.title}"`);
    if (found) claimed.add(found.id);
    return found;
  }

  async function apply(
    user: SafeUser, draft: DraftProduct, entry: PluginEntry | null, dryRun: boolean, warnings: Set<string>, canPublish: boolean,
  ): Promise<'created' | 'updated' | 'unchanged'> {
    const data = await pp.content.clean('product', draft.data);
    const stored = entry ? (await store.variantsOf([entry.id])).get(entry.id) ?? [] : [];
    const productData = entry ? await store.productData(entry.id) : { options: [], length: null, width: null, height: null };

    const left = new Set(stored);
    const next: VariantInput[] = [];
    const stock: Array<number | undefined> = [];
    for (const variant of draft.variants) {
      const old = [...left].find((one) => variant.sku && one.sku === variant.sku)
        ?? [...left].find((one) => choiceKey(one.options) === choiceKey(variant.options));
      if (old) left.delete(old);
      const given = Object.fromEntries(Object.entries(variant).filter(([key, value]) => value !== undefined && !['row', 'stock'].includes(key)));
      const base = old ? inputOf(old) : EMPTY_VARIANT;
      next.push({ ...base, ...given, sku: variant.sku ?? old?.sku ?? null, options: variant.options } as VariantInput);
      stock.push(variant.stock !== undefined && variant.stock !== (old?.stock ?? 0) ? variant.stock : undefined);
    }
    // Variants the file does not name stay, except the empty one every new product starts with
    for (const old of left) {
      const placeholder = !old.sku && !old.price && !Object.keys(old.options).length && next.some((one) => Object.keys(one.options).length);
      if (!placeholder) {
        next.push(inputOf(old));
        stock.push(undefined);
      }
    }
    // Only checks the limit
    const options = optionsOf(productData.options, next.map((one) => one.options));
    combinations(options.slice(0, 3).map((option) => ({ ...option, values: option.values.slice(0, 1) })));
    if (next.length > 100) throw new ShopError('A product can have at most 100 variants');

    const nextData = {
      options,
      length: draft.length ?? productData.length,
      width: draft.width ?? productData.width,
      height: draft.height ?? productData.height,
    };
    const variantsChanged = next.length !== stored.length || next.some((one) => !stored.some((old) => same(inputOf(old), one)));
    const stockChanged = stock.some((value) => value !== undefined);
    const productChanged = !same(
      [productData.options, productData.length, productData.width, productData.height],
      [nextData.options, nextData.length, nextData.width, nextData.height],
    );
    const names = draft.categories && draft.categories.map(slugify).sort();
    const entryChanged = !entry
      || entry.title !== draft.title
      || Object.entries(data).some(([key, value]) => key in draft.data && !same(entry.data[key], value))
      || (names !== undefined && !same(names, entry.terms.map((term) => slugify(term.name)).sort()))
      || (draft.published !== undefined && draft.published !== entry.published);

    if (entry && !entryChanged && !variantsChanged && !stockChanged && !productChanged) return 'unchanged';
    // Saving a published product puts the change live
    const publishes = (draft.published !== undefined && draft.published !== (entry?.published ?? false))
      || (!!entry?.published && entryChanged);
    if (publishes && !canPublish) throw new ShopError('Missing permission: content.product.publish, to publish, unpublish or change a published product');
    if (dryRun) return entry ? 'updated' : 'created';

    const input: PluginEntryInput = {
      title: draft.title,
      data: draft.data,
      ...(draft.published !== undefined && { published: draft.published }),
      ...(draft.categories && { terms: { taxonomy: TAXONOMY, names: draft.categories } }),
    };
    // SKUs are checked before the product exists, so that no half product stays
    for (const one of next) {
      const owner = one.sku ? await store.variantBySku(one.sku) : null;
      if (owner && owner.productId !== entry?.id) throw new ShopError(`The SKU "${one.sku}" belongs to another product`);
    }
    let id = entry?.id;
    if (!entry) id = (await pp.content.create(user, 'product', { ...input, title: draft.title, slug: draft.slug })).id;
    else if (entryChanged) {
      if (entry.hasDraft) warnings.add(`"${entry.title}" has unpublished changes. The import was added to them, not published`);
      await pp.content.update(user, entry.id, input);
    }
    const saved = await store.saveVariants(id!, next, nextData);
    for (const [index, value] of stock.entries()) {
      if (value !== undefined) await store.moveStock(saved[index]!.id, { set: value }, 'CSV import', user.username);
    }
    return entry ? 'updated' : 'created';
  }

  async function exportCsv(): Promise<string> {
    const decimals = decimalsOf(await currency());
    const entries = (await pp.content.find({ type: 'product', drafts: true })).items.reverse();
    const variants = await store.variantsOf(entries.map((entry) => entry.id));
    const lines = [COLUMNS.map(csv.cell).join(',')];
    const textOf = (value: unknown) => (value === undefined || value === null ? '' : String(value));
    for (const entry of entries) {
      const data = await store.productData(entry.id);
      for (const variant of variants.get(entry.id) ?? []) {
        const options = Object.entries(variant.options);
        const cells: Record<typeof COLUMNS[number], string> = {
          slug: entry.slug,
          title: entry.title,
          status: entry.published ? 'publish' : 'draft',
          summary: textOf(entry.data.summary),
          description: textOf(entry.data.description),
          categories: entry.terms.map((term) => term.name).join('|'),
          image: textOf(entry.data.image),
          gallery: Array.isArray(entry.data.gallery) ? entry.data.gallery.join('|') : '',
          sku: textOf(variant.sku),
          option1_name: options[0]?.[0] ?? '', option1_value: options[0]?.[1] ?? '',
          option2_name: options[1]?.[0] ?? '', option2_value: options[1]?.[1] ?? '',
          option3_name: options[2]?.[0] ?? '', option3_value: options[2]?.[1] ?? '',
          price: amountText(variant.price, decimals),
          compare_price: variant.comparePrice === null ? '' : amountText(variant.comparePrice, decimals),
          tax_class: variant.taxClass,
          shipping_class: variant.shippingClass ?? '',
          delivery: variant.delivery ?? 'shipping',
          weight_g: textOf(variant.weight),
          track_stock: variant.trackStock ? '1' : '0',
          stock: variant.trackStock ? String(variant.stock) : '',
          variant_image: variant.image,
          active: variant.active ? '1' : '0',
          length_mm: textOf(data.length), width_mm: textOf(data.width), height_mm: textOf(data.height),
        };
        lines.push(COLUMNS.map((column) => csv.cell(cells[column])).join(','));
      }
    }
    return `${lines.join('\r\n')}\r\n`;
  }

  return { importCsv, exportCsv };
}
