// The hooks of the shop, which other plugins use

import type { PaymentProvider } from './payments.js';
import type { ShippingMethod } from './shipping.js';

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

export interface OrderRef {
  orderId: string;
  number: number;
}

export interface CartTotals {
  subtotal: number;
  shipping: number;
  total: number;
}

export interface OrderedItem {
  variantId: string;
  quantity: number;
  unitPrice: number;
}

declare module '@pagepress/plugin-sdk' {
  interface FilterMap {
    'shop.product.price': { value: ShopPrice; ctx: VariantContext };
    'shop.product.purchasable': { value: boolean; ctx: VariantContext };
    'shop.cart.totals': { value: CartTotals; ctx: { items: OrderedItem[]; shippingMethod: string; viewer: VariantContext['viewer'] } };
    /** A guard: throwing HookAbort stops the order with that message */
    'shop.order.beforeCreate': { value: { email: string; total: number; currency: string }; ctx: { items: OrderedItem[]; viewer: VariantContext['viewer'] } };
    'shop.payment.providers': { value: PaymentProvider[]; ctx: Record<string, never> };
    'shop.shipping.methods': { value: ShippingMethod[]; ctx: Record<string, never> };
  }
  interface ActionMap {
    'shop.stock.changed': StockChange;
    'shop.order.created': OrderRef;
    'shop.order.paid': OrderRef;
    'shop.order.shipped': OrderRef;
    'shop.order.cancelled': OrderRef;
  }
}
