// The blocks of the shop. `load` runs on the server; the builder shows a placeholder instead

import type { createElement as CreateElement, ReactNode } from 'react';
import type { z as Zod } from 'zod';
import type { BlockContext, BlockDefinition, Props, ViewProps } from '@pagepress/blocks';
import type { ShownProduct, ShownVariant } from './catalog.js';
import { SHOP_SCRIPT } from './client.js';
import type { Language, Texts } from './texts.js';

export interface Card {
  id: string;
  title: string;
  url: string;
  image: string;
  price: string;
  compare: string;
  soldOut: boolean;
}

/** What the script of the cart and checkout needs. Nothing personal, so pages stay cacheable */
export interface CheckoutData {
  texts: Texts;
  language: Language;
  cartPath: string;
  checkoutPath: string;
  /** The label of the button that orders */
  order: string;
  legal: string;
  /** Asked for digital content */
  consent: string;
  links: Array<{ href: string; label: string }>;
}

export interface ProductData {
  product: ShownProduct;
  selected: ShownVariant | undefined;
  note: string;
  cart: CheckoutData;
}

export interface AccountOrders {
  /** Shown to one person only, so the page is not cached */
  personal: true;
  loggedIn: boolean;
  orders: Array<{
    id: string; number: number; date: string; status: string; total: string;
    items: string[]; invoices: Array<{ id: string; label: string }>;
  }>;
  addresses: string[];
}

export interface ListData {
  cards: Card[];
  page: number;
  pages: number;
  /** The address parameters, to build the links of the other pages */
  query: Record<string, string>;
}

export interface FilterData {
  categories: Array<{ slug: string; name: string }>;
  options: Array<{ name: string; values: string[] }>;
  query: Record<string, string>;
}

export type Loader = (name: string, props: Props, ctx: BlockContext) => Promise<unknown>;

/** Changes price, picture, stock, button and address with the chosen variant, without loading the page again */
const VARIANT_SCRIPT = `(function(){[].forEach.call(document.querySelectorAll('form[data-shop-variants]'),function(form){
var list=JSON.parse(form.getAttribute('data-shop-variants')),id=form.getAttribute('data-product'),select=form.querySelector('select'),button=form.querySelector('button');
if(button)button.hidden=true;
function each(kind,change){[].forEach.call(document.querySelectorAll('[data-shop="'+kind+'"][data-product="'+id+'"]'),change)}
select.addEventListener('change',function(){var v=list[select.value];if(!v)return;
each('price',function(e){e.textContent=v.price});each('compare',function(e){e.textContent=v.compare});
each('stock',function(e){e.textContent=v.stock});each('buy',function(e){e.setAttribute('data-variant',select.value);e.setAttribute('data-purchasable',v.buy);e.disabled=!v.buy});
each('image',function(e){e.src=v.image||e.getAttribute('data-default')});
var url=new URL(location.href);url.searchParams.set('variant',select.value);history.replaceState(null,'',url)})})})();`;

export function shopBlocks(createElement: typeof CreateElement, z: typeof Zod, load?: Loader): BlockDefinition[] {
  const h = createElement;

  const block = (
    name: string, label: string, icon: string, description: string,
    view: (data: unknown, props: Props) => ReactNode,
    extra: Partial<BlockDefinition> = {},
  ): BlockDefinition => ({
    name: `shop/${name}`,
    version: 1,
    label,
    icon,
    category: 'advanced',
    palette: { id: `shop-${name}`, description },
    defaults: {},
    schema: z.object({}),
    controls: {},
    accepts: false,
    css: () => ({ root: {} }),
    ...(load && { load: (props: Props, ctx: BlockContext) => load(name, props, ctx) }),
    View: ({ attrs, overlay, props, env, data }: ViewProps & { data?: unknown }) => h(
      'div', attrs, overlay,
      // In the builder there is no data
      data !== undefined && data !== null ? view(data, props) : env.mode === 'server' && !env.canvas ? null : description,
    ),
    ...extra,
  });

  const image = (src: string, alt: string, extraProps: Record<string, unknown> = {}) =>
    (src ? h('img', { src, alt, loading: 'lazy', ...extraProps }) : h('span', { className: 'pp-shop-noimage', 'aria-hidden': true }));

  const cards = (list: Card[]) => h('ul', { className: 'pp-shop-cards' }, list.map((card) => h(
    'li', { key: card.id, className: 'pp-shop-card' },
    h('a', { href: card.url }, image(card.image, ''), h('span', { className: 'pp-shop-title' }, card.title)),
    h('p', { className: 'pp-shop-price' }, card.price, card.compare ? h('s', null, card.compare) : null),
    card.soldOut ? h('p', { className: 'pp-shop-soldout' }, 'Out of stock') : null,
  )));

  const list = (data: unknown) => {
    const { cards: found, page, pages, query } = data as ListData;
    const href = (number: number) => `?${new URLSearchParams({ ...query, page: String(number) })}`;
    return [
      found.length ? h('div', { key: 'cards' }, cards(found)) : h('p', { key: 'none' }, 'No products found.'),
      pages > 1 ? h('nav', { key: 'pages', className: 'pp-pagination', 'aria-label': 'Pages' },
        page > 1 ? h('a', { href: href(page - 1), rel: 'prev' }, 'Previous') : null,
        h('span', { 'aria-current': 'page' }, `${page} / ${pages}`),
        page < pages ? h('a', { href: href(page + 1), rel: 'next' }, 'Next') : null) : null,
    ];
  };

  const select = (name: string, label: string, value: string, options: Array<[string, string]>) => h(
    'label', { key: name }, label,
    h('select', { name, defaultValue: value },
      h('option', { value: '' }, 'All'), options.map(([key, text]) => h('option', { key, value: key }, text))),
  );

  const filter = (data: unknown) => {
    const { categories, options, query } = data as FilterData;
    const price = (name: string, label: string) => h('label', null, label,
      h('input', { name, type: 'text', inputMode: 'decimal', size: 8, defaultValue: query[name] ?? '' }));
    return h('form', { method: 'get', className: 'pp-shop-filter' },
      categories.length ? select('term', 'Category', query.term ?? '', categories.map((one) => [one.slug, one.name])) : null,
      options.map((option) => select(`opt_${option.name}`, option.name, query[`opt_${option.name}`] ?? '', option.values.map((value) => [value, value]))),
      price('price_min', 'Price from'),
      price('price_max', 'Price to'),
      h('label', null, h('input', { type: 'checkbox', name: 'in_stock', value: '1', defaultChecked: !!query.in_stock }), 'Only available'),
      h('button', { type: 'submit' }, 'Filter'));
  };

  const productImage = (data: unknown) => {
    const { product, selected } = data as ProductData;
    const main = selected?.image || product.image;
    return [
      h('div', { key: 'main', className: 'pp-shop-image' },
        image(main, product.title, { 'data-shop': 'image', 'data-product': product.id, 'data-default': product.image, loading: 'eager' })),
      product.gallery.length > 1 ? h('ul', { key: 'gallery', className: 'pp-shop-gallery' }, product.gallery.map((src, index) => h(
        'li', { key: src }, h('a', { href: src }, image(src, `${product.title} ${index + 1}`))))) : null,
    ];
  };

  const price = (data: unknown) => {
    const { product, selected, note } = data as ProductData;
    if (!selected) return null;
    const mark = (kind: string) => ({ 'data-shop': kind, 'data-product': product.id });
    return [
      h('p', { key: 'price', className: 'pp-shop-price' }, h('span', mark('price'), selected.priceText), h('s', mark('compare'), selected.compareText)),
      h('p', { key: 'note', className: 'pp-shop-note' }, note),
    ];
  };

  const variants = (data: unknown) => {
    const { product, selected } = data as ProductData;
    if (product.variants.length < 2) return null;
    const known = Object.fromEntries(product.variants.map((one) => [one.id, {
      price: one.priceText, compare: one.compareText, stock: one.stockText, image: one.image, buy: one.purchasable,
    }]));
    return h('form', { method: 'get', className: 'pp-shop-variants', 'data-shop-variants': JSON.stringify(known), 'data-product': product.id },
      h('label', null, 'Variant',
        h('select', { name: 'variant', defaultValue: selected?.id },
          product.variants.map((one) => h('option', { key: one.id, value: one.id }, one.inStock ? one.label : `${one.label} (out of stock)`)))),
      h('button', { type: 'submit' }, 'Show'));
  };

  const stockStatus = (data: unknown) => {
    const { product, selected } = data as ProductData;
    return selected ? h('p', { className: 'pp-shop-stock', 'data-shop': 'stock', 'data-product': product.id }, selected.stockText) : null;
  };

  // Its script enables it, so that without JavaScript there is no button that does nothing
  const buyButton = (data: unknown, props: Props) => {
    const { product, selected, cart } = data as ProductData;
    return h('button', {
      type: 'button', disabled: true, className: 'pp-shop-buy pp-shop-button', 'data-shop': 'buy', 'data-product': product.id,
      'data-variant': selected?.id, 'data-purchasable': String(!!selected?.purchasable), 'data-shop-config': JSON.stringify(cart),
    }, String(props.label || cart.texts.add));
  };

  const holder = (data: unknown, attribute: string, ...children: ReactNode[]) =>
    h('div', { [attribute]: '', 'data-shop-config': JSON.stringify(data) }, ...children);
  const content = (data: unknown) => h('div', { className: 'pp-shop-content' }, (data as CheckoutData).texts.loading);

  const cart = (data: unknown) => holder(data, 'data-shop-cart', content(data));
  const checkout = (data: unknown) => holder(data, 'data-shop-checkout', content(data));
  const miniCart = (data: unknown) => {
    const { texts } = data as CheckoutData;
    return holder(data, 'data-shop-minicart',
      h('button', { type: 'button', className: 'pp-shop-open' }, `${texts.cart} (`, h('span', { 'data-shop-count': '' }, '0'), ')'),
      h('dialog', { className: 'pp-shop-drawer', 'aria-label': texts.cart },
        h('div', { className: 'pp-shop-drawer-body' },
          h('button', { type: 'button', className: 'pp-shop-close' }, texts.close),
          h('h2', null, texts.cart),
          content(data))));
  };

  const account = (data: unknown) => {
    const { loggedIn, orders, addresses } = data as AccountOrders;
    if (!loggedIn) return h('p', null, h('a', { href: '/pp-account/login' }, 'Log in'), ' to see your orders.');
    return [
      h('h2', { key: 'h' }, 'Your orders'),
      orders.length ? h('ul', { key: 'orders' }, orders.map((order) => h('li', { key: order.id },
        h('strong', null, `Order ${order.number}`), ` · ${order.date} · ${order.status} · ${order.total}`,
        h('ul', null, order.items.map((item, index) => h('li', { key: index }, item))),
        order.invoices.map((invoice) => h('a', { key: invoice.id, href: `/pp-admin/api/x/shop/account/invoices/${invoice.id}` }, `${invoice.label} (PDF) `)),
      ))) : h('p', { key: 'none' }, 'No orders yet.'),
      addresses.length ? h('h2', { key: 'a' }, 'Your addresses') : null,
      h('ul', { key: 'addresses' }, addresses.map((address) => h('li', { key: address }, address))),
    ];
  };

  const withdrawal = (data: unknown) => holder(data, 'data-shop-withdrawal', content(data));

  const count = (label: string, max: number) => ({ type: 'number' as const, label, min: 1, max, step: 1 });

  return [
    block('account', 'My Orders', 'ReceiptText', 'The orders, invoices and addresses of the logged-in member', account),
    block('product-list', 'Product List', 'LayoutGrid', 'The products, or those of the category of the page', list, {
      defaults: { perPage: 12, category: '' },
      schema: z.object({ perPage: z.coerce.number().int().min(1).max(100).optional(), category: z.string().max(100).optional() }),
      controls: { perPage: count('Products per page', 100), category: { type: 'text', label: 'Only this category (address name)' } },
    }),
    block('product-filter', 'Product Filter', 'Filter', 'Filter by category, price, options and availability', filter),
    block('product-image', 'Product Image', 'Image', 'The pictures of the product', productImage),
    block('price', 'Price', 'Tag', 'The price of the product', price),
    block('variants', 'Variant Choice', 'ListChecks', 'Choose size, colour and such', variants, { script: VARIANT_SCRIPT }),
    block('stock', 'Stock Status', 'PackageCheck', 'Whether the product is in stock', stockStatus),
    block('buy-button', 'Buy Button', 'ShoppingCart', 'Adds the chosen variant to the cart', buyButton, {
      script: SHOP_SCRIPT,
      defaults: { label: '' },
      schema: z.object({ label: z.string().max(100).optional() }),
      controls: { label: { type: 'text', label: 'Label' } },
    }),
    block('cart', 'Cart', 'ShoppingCart', 'The cart of the visitor', cart, { script: SHOP_SCRIPT }),
    block('mini-cart', 'Small Cart', 'ShoppingBag', 'The number of items, and the cart sliding in. For the header', miniCart, { script: SHOP_SCRIPT }),
    block('checkout', 'Checkout', 'CreditCard', 'Address, shipping, payment and order', checkout, { script: SHOP_SCRIPT }),
    block('withdrawal', 'Withdrawal', 'Undo2', 'Consumers withdraw from their order here', withdrawal, { script: SHOP_SCRIPT }),
    block('related', 'Related Products', 'Boxes', 'Products of the same categories', (data) => {
      const found = (data as { cards: Card[] }).cards;
      return found.length ? [h('h2', { key: 'h' }, 'Related products'), h('div', { key: 'c' }, cards(found))] : null;
    }, {
      defaults: { limit: 4 },
      schema: z.object({ limit: z.coerce.number().int().min(1).max(12).optional() }),
      controls: { limit: count('Products', 12) },
    }),
  ];
}
