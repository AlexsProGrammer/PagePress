// The templates the shop starts with, for a product and for the list of products

type Spec = [id: string, type: string, props: Record<string, unknown>, children?: Spec[]];

function tree(specs: Spec[]): Record<string, unknown> {
  const nodes: Record<string, unknown> = {};
  const add = ([id, type, props, children]: Spec, parent?: string): string => {
    nodes[id] = {
      ...(parent && { parent }), type: { resolvedName: type }, displayName: type.replace('shop/', ''), props,
      custom: {}, hidden: false, linkedNodes: {}, isCanvas: !!children, nodes: (children ?? []).map((child) => add(child, id)),
    };
    return id;
  };
  add(['ROOT', 'Container', {}, specs]);
  return nodes;
}

const bound = (field: string) => ({ field, fallback: '' });

export const singleTemplate = () => tree([
  ['top', 'Grid', { gridColumns: '2', gridColumnsTablet: '2', gridColumnsMobile: '1', gap: 32 }, [
    ['left', 'Div', {}, [['image', 'shop/product-image', {}]]],
    ['right', 'Div', {}, [
      ['title', 'Heading', { level: 1, text: 'Product', dynamicBindings: { text: bound('item.title') } }],
      ['price', 'shop/price', {}],
      ['variants', 'shop/variants', {}],
      ['stock', 'shop/stock', {}],
      ['buy', 'shop/buy-button', { label: '' }],
      ['summary', 'Text', { text: '', dynamicBindings: { text: bound('item.summary') } }],
    ]],
  ]],
  ['description', 'EntryContent', { field: 'description' }],
  ['related', 'shop/related', { limit: 4 }],
]);

export const archiveTemplate = () => tree([
  ['title', 'Heading', { level: 1, text: 'Products', dynamicBindings: { text: bound('archive.title') } }],
  ['filter', 'shop/product-filter', {}],
  ['list', 'shop/product-list', { perPage: 12, category: '' }],
]);

export const cartPage = () => tree([
  ['title', 'Heading', { level: 1, text: 'Cart' }],
  ['cart', 'shop/cart', {}],
]);

export const checkoutPage = () => tree([
  ['title', 'Heading', { level: 1, text: 'Checkout' }],
  ['checkout', 'shop/checkout', {}],
]);

export const withdrawalPage = () => tree([
  ['title', 'Heading', { level: 1, text: 'Withdraw from a contract' }],
  ['withdrawal', 'shop/withdrawal', {}],
]);
