// How an order gets to the customer: the flat rate and pick up of the settings, or zones by country
// and postcode. A plugin adds others with the filter `shop.shipping.methods`

import type { ShopSettings } from './settings.js';
import type { Language } from './texts.js';

export interface ShippingOrder {
  subtotal: number;
  currency: string;
  /** Two letters, and the postcode, of the delivery */
  country: string;
  postcode: string;
  /** Grams of the goods that are sent */
  weight: number;
  /** Items that are sent */
  count: number;
  /** The shipping classes among them */
  classes: string[];
}

export interface ShippingMethod {
  id: string;
  label: (language: Language) => string;
  /** The cost in the smallest unit, or null when this method does not fit the order */
  price: (order: ShippingOrder) => number | null;
}

export const BASES = ['flat', 'amount', 'weight', 'count'] as const;

export interface ZoneMethod {
  id: string;
  name: string;
  /** What the tiers look at */
  basis: (typeof BASES)[number];
  /** The price from this subtotal, weight in grams or number of items on */
  tiers: Array<{ from: number; price: number }>;
  /** Added once for each shipping class in the order */
  classSurcharges: Record<string, number>;
  /** Free from this subtotal. 0 is never */
  freeFrom: number;
}

export interface Zone {
  name: string;
  /** Country codes; `*` is every country */
  countries: string[];
  /** Empty is every postcode. `12*` starts with, `1000-1999` is a range of numbers */
  postcodes: string[];
  methods: ZoneMethod[];
}

export function postcodeMatches(patterns: readonly string[], postcode: string): boolean {
  if (!patterns.length) return true;
  const value = postcode.replace(/\s/g, '').toUpperCase();
  return patterns.some((raw) => {
    const pattern = raw.replace(/\s/g, '').toUpperCase();
    const range = /^(\d+)-(\d+)$/.exec(pattern);
    if (range) return /^\d+$/.test(value) && value.length === range[1]!.length && Number(value) >= Number(range[1]) && Number(value) <= Number(range[2]);
    return pattern.endsWith('*') ? value.startsWith(pattern.slice(0, -1)) : value === pattern;
  });
}

/** The first zone that fits wins, so narrow ones come first */
export const zoneOf = (zones: readonly Zone[], country: string, postcode: string) => zones.find((zone) =>
  (zone.countries.includes(country) || zone.countries.includes('*')) && postcodeMatches(zone.postcodes, postcode));

export function zonePrice(method: ZoneMethod, order: ShippingOrder): number | null {
  const measure = { flat: 0, amount: order.subtotal, weight: order.weight, count: order.count }[method.basis];
  let tier: ZoneMethod['tiers'][number] | undefined;
  for (const one of method.tiers) if (one.from <= measure && (!tier || one.from > tier.from)) tier = one;
  if (!tier) return null;
  if (method.freeFrom > 0 && order.subtotal >= method.freeFrom) return 0;
  return order.classes.reduce((sum, name) => sum + (method.classSurcharges[name] ?? 0), tier.price);
}

export function builtInShipping(settings: ShopSettings, zones: readonly Zone[] = []): ShippingMethod[] {
  const methods: ShippingMethod[] = [];
  if (zones.length) {
    for (const id of new Set(zones.flatMap((zone) => zone.methods.map((one) => one.id)))) {
      const all = zones.flatMap((zone) => zone.methods.filter((one) => one.id === id));
      methods.push({
        id: `zone-${id}`,
        label: () => all[0]!.name,
        price: (order) => {
          const method = zoneOf(zones, order.country, order.postcode)?.methods.find((one) => one.id === id);
          return method ? zonePrice(method, order) : null;
        },
      });
    }
  } else if (settings.flatRateEnabled) {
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
