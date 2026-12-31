// Products as the site shows them: prices and availability after the hooks, filtered and formatted

import type { PluginContext, PluginEntry } from '@pagepress/plugin-sdk';
import { formatMoney, parseAmount, decimalsOf } from './money.js';
import { choiceLabel } from './options.js';
import type { ShopSettings } from './settings.js';
import type { Store, Variant } from './store.js';
import type { ShopPrice } from './types.js';

export type Viewer = { username: string; role: string } | null;

export interface ShownVariant {
  id: string;
  sku: string | null;
  label: string;
  options: Record<string, string>;
  price: ShopPrice;
  priceText: string;
  compareText: string;
  inStock: boolean;
  stockText: string;
  purchasable: boolean;
  image: string;
}

export interface ShownProduct {
  id: string;
  title: string;
  url: string;
  summary: string;
  image: string;
  gallery: string[];
  variants: ShownVariant[];
  terms: PluginEntry['terms'];
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

export function createCatalog(pp: PluginContext, store: Store, settings: () => Promise<ShopSettings>) {
  async function shownVariant(variant: Variant, viewer: Viewer, config: ShopSettings): Promise<ShownVariant> {
    const ctx = { productId: variant.productId, variantId: variant.id, sku: variant.sku, viewer };
    const price = await pp.filters.apply('shop.product.price', {
      amount: variant.price, currency: config.currency,
      compareAmount: variant.comparePrice !== null && variant.comparePrice > variant.price ? variant.comparePrice : null,
    }, ctx);
    const inStock = !variant.trackStock || variant.stock > 0;
    const format = (amount: number) => formatMoney({ amount, currency: price.currency }, config.locale);
    return {
      id: variant.id,
      sku: variant.sku,
      label: choiceLabel(variant.options),
      options: variant.options,
      price,
      priceText: format(price.amount),
      compareText: price.compareAmount === null ? '' : format(price.compareAmount),
      inStock,
      stockText: inStock ? 'In stock' : 'Out of stock',
      purchasable: await pp.filters.apply('shop.product.purchasable', inStock, ctx),
      image: variant.image,
    };
  }

  /** `lang` is the language of the page: it decides how prices are written */
  async function shown(entries: PluginEntry[], viewer: Viewer, lang?: string): Promise<ShownProduct[]> {
    const config = { ...await settings(), ...(lang && { locale: lang }) };
    // Stock and prices are those of the product in the main language
    const variants = await store.variantsOf(entries.map((entry) => entry.sharedId));
    const result: ShownProduct[] = [];
    for (const entry of entries) {
      const list: ShownVariant[] = [];
      for (const variant of variants.get(entry.sharedId) ?? []) {
        if (variant.active) list.push(await shownVariant(variant, viewer, config));
      }
      const gallery = Array.isArray(entry.data.gallery) ? entry.data.gallery.map(String) : [];
      const image = textOf(entry.data.image) || gallery[0] || '';
      result.push({
        id: entry.id, title: entry.title, url: entry.path ?? '', summary: textOf(entry.data.summary),
        image, gallery: [...new Set([image, ...gallery].filter(Boolean))], variants: list, terms: entry.terms,
      });
    }
    return result;
  }

  async function product(id: string, viewer: Viewer, lang?: string): Promise<ShownProduct | null> {
    const { items } = await pp.content.find({ type: 'product', ids: [id] });
    return (await shown(items, viewer, lang))[0] ?? null;
  }

  async function all(viewer: Viewer, terms?: string[], lang?: string): Promise<ShownProduct[]> {
    return shown((await pp.content.find({ type: 'product', terms, lang })).items, viewer, lang);
  }

  async function related(id: string, viewer: Viewer, limit: number, lang?: string): Promise<ShownProduct[]> {
    return shown((await pp.content.find({ type: 'product', sameTermsAs: id, limit, lang })).items, viewer, lang);
  }

  /** `price_min`, `price_max`, `in_stock`, `opt_<name>`. One variant must fit all of them */
  async function filter(products: ShownProduct[], query: Readonly<Record<string, string>>): Promise<ShownProduct[]> {
    const decimals = decimalsOf((await settings()).currency);
    const bound = (name: string) => (query[name] ? parseAmount(query[name]!, decimals) : null);
    const min = bound('price_min');
    const max = bound('price_max');
    const chosen = Object.entries(query).filter(([name, value]) => name.startsWith('opt_') && value);
    if (min === null && max === null && !query.in_stock && chosen.length === 0) return products;
    return products.filter((one) => one.variants.some((variant) => (min === null || variant.price.amount >= min)
      && (max === null || variant.price.amount <= max)
      && (!query.in_stock || variant.purchasable)
      && chosen.every(([name, value]) => variant.options[name.slice(4)] === value)));
  }

  return { shown, product, all, related, filter };
}

export type Catalog = ReturnType<typeof createCatalog>;

/** The chosen variant of the address, else the first that can be bought */
export const selectedVariant = (product: ShownProduct, wanted: string | undefined) =>
  product.variants.find((one) => one.id === wanted) ?? product.variants.find((one) => one.purchasable) ?? product.variants[0];

/** `from 5 €` when the variants differ */
export function priceRange(product: ShownProduct): { text: string; compare: string } {
  const sorted = [...product.variants].sort((a, b) => a.price.amount - b.price.amount);
  const low = sorted[0];
  if (!low) return { text: '', compare: '' };
  const differs = low.price.amount !== sorted[sorted.length - 1]!.price.amount;
  return { text: differs ? `from ${low.priceText}` : low.priceText, compare: differs ? '' : low.compareText };
}
