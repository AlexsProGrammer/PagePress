// What the routes of the shop answer, for the admin

import type { ShopSettings } from './settings.js';
import type { ProductData, Variant } from './store.js';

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
