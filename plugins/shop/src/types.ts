// The hooks of the shop, which other plugins use

export interface ShopPrice {
  amount: number;
  currency: string;
  /** The former price, shown struck through */
  compareAmount: number | null;
}

export interface VariantContext {
  productId: string;
  variantId: string;
  sku: string | null;
  /** Null for a visitor, and in the data for search engines */
  viewer: { username: string; role: string } | null;
}

export interface StockChange {
  productId: string;
  variantId: string;
  delta: number;
  quantity: number;
  reason: string;
}

declare module '@pagepress/plugin-sdk' {
  interface FilterMap {
    'shop.product.price': { value: ShopPrice; ctx: VariantContext };
    'shop.product.purchasable': { value: boolean; ctx: VariantContext };
  }
  interface ActionMap {
    'shop.stock.changed': StockChange;
  }
}
