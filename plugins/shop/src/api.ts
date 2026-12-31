// What the routes of the shop answer, for the admin

import type { ShopSettings } from './settings.js';
import type { OrderStatus } from './states.js';
import type { ProductData, Variant } from './store.js';
import type { ItemRow, OrderRow } from './tables.js';

export interface ProductResponse extends ProductData {
  variants: Variant[];
  settings: ShopSettings;
}

export interface ProductRows {
  products: Array<{ id: string; title: string; published: boolean; variants: Variant[] }>;
  page: number;
  totalPages: number;
  settings: ShopSettings;
}

export interface OrderList {
  orders: Array<{ id: string; number: number; status: OrderStatus; name: string; email: string; total: number; currency: string; attention: string; createdAt: number }>;
  page: number;
  totalPages: number;
}

export interface OrderDetail {
  order: Omit<OrderRow, 'token' | 'idempotencyKey' | 'cartId' | 'ipHash'>;
  /** Paid outside the site, so it is marked as paid by hand */
  manual: boolean;
  paymentLabel: string;
  payment: { reference: string; status: string } | null;
  items: ItemRow[];
  history: Array<{ id: number; type: string; text: string; userName: string | null; createdAt: string | null }>;
  parcels: Array<{ id: number; carrier: string; tracking: string }>;
  refunds: Array<{ id: string; amount: number; reason: string; userName: string | null }>;
  documents: Array<{ id: string; label: string; kind: 'invoice' | 'credit'; electronic: boolean }>;
}
