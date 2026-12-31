// How an order gets to the customer. A plugin adds others with the filter `shop.shipping.methods`

import type { ShopSettings } from './settings.js';
import type { Language } from './texts.js';

export interface ShippingMethod {
  id: string;
  label: (language: Language) => string;
  /** The cost in the smallest unit, or null when this method does not fit the order */
  price: (order: { subtotal: number; currency: string }) => number | null;
}

export function builtInShipping(settings: ShopSettings): ShippingMethod[] {
  const methods: ShippingMethod[] = [];
  if (settings.flatRateEnabled) {
    methods.push({
      id: 'flat',
      label: (language) => (language === 'de' ? 'Versand' : 'Shipping'),
      price: ({ subtotal }) => (settings.freeShippingFrom > 0 && subtotal >= settings.freeShippingFrom ? 0 : settings.flatRate),
    });
  }
  if (settings.pickupEnabled) {
    methods.push({ id: 'pickup', label: (language) => (language === 'de' ? 'Abholung' : 'Pick up'), price: () => 0 });
  }
  return methods;
}
