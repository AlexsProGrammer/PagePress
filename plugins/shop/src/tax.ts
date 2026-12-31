// The one place that calculates tax, discounts and totals. Pure, in the smallest unit of the currency.
// The rules are a best effort: rates, texts and switches are settings, and a tax advisor should check them

import { percentOf, removeTax, sumAmounts } from './money.js';

export const TAX_CLASSES = ['standard', 'reduced', 'none'] as const;
export type TaxClass = (typeof TAX_CLASSES)[number];
export type Rounding = 'line' | 'total';

export const EU_COUNTRIES = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
] as const;
export const isEu = (country: string) => (EU_COUNTRIES as readonly string[]).includes(country);

export interface TaxRate {
  country: string;
  taxClass: 'standard' | 'reduced';
  /** Basis points: 19 % is 1900 */
  rate: number;
  /** YYYY-MM-DD */
  validFrom: string;
}

/** The class of a variant, also in the words of WooCommerce. Null when it is not known */
export function taxClassOf(value: string): TaxClass | null {
  const name = value.trim().toLowerCase();
  if (name === '' || name === 'standard') return 'standard';
  if (name === 'reduced' || name === 'reduced-rate') return 'reduced';
  if (name === 'none' || name === 'zero' || name === 'zero-rate') return 'none';
  return null;
}

/** The rate that applies on a day, or null when none is set for it */
export function rateOn(rates: readonly TaxRate[], country: string, taxClass: TaxClass, date: string): number | null {
  if (taxClass === 'none') return 0;
  let found: TaxRate | undefined;
  for (const one of rates) {
    if (one.country === country && one.taxClass === taxClass && one.validFrom <= date && (!found || one.validFrom > found.validFrom)) found = one;
  }
  return found?.rate ?? null;
}

export type Treatment = 'standard' | 'reverse-charge' | 'export' | 'small-business' | 'untaxed';

export interface TaxSituation {
  smallBusiness: boolean;
  home: string;
  destination: string;
  /** Tax of the country of delivery for consumers in other EU countries */
  oss: boolean;
  exportTaxFree: boolean;
  /** A VAT ID of the country of delivery, confirmed by the EU */
  validVatId: boolean;
}

/** Which tax applies, and of which country */
export function treatmentFor(s: TaxSituation): { treatment: Treatment; country: string } {
  if (s.smallBusiness) return { treatment: 'small-business', country: s.home };
  if (s.destination === s.home) return { treatment: 'standard', country: s.home };
  if (isEu(s.destination)) {
    if (s.validVatId && isEu(s.home)) return { treatment: 'reverse-charge', country: s.home };
    return { treatment: 'standard', country: s.oss && isEu(s.home) ? s.destination : s.home };
  }
  return { treatment: s.exportTaxFree ? 'export' : 'standard', country: s.home };
}

/**
 * Split a whole number in proportion to the weights, without losing a unit: everybody gets the part
 * rounded down, and the rest goes to the largest remainders, the first one first
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (sum === 0n) return weights.map(() => 0);
  const parts = weights.map((weight, index) => {
    const exact = BigInt(total) * BigInt(weight);
    return { index, share: exact / sum, rest: exact % sum };
  });
  let left = BigInt(total) - parts.reduce((a, b) => a + b.share, 0n);
  for (const part of [...parts].sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1))) {
    if (left <= 0n) break;
    part.share += 1n;
    left -= 1n;
  }
  return parts.map((part) => Number(part.share));
}

export interface Part {
  rate: number;
  net: number;
  tax: number;
  gross: number;
}

export interface CalcLine {
  /** The price of the whole line, in the price mode of the shop */
  amount: number;
  /** The rate that is charged */
  rate: number;
  /** Where nothing is charged but the price has tax in it: the rate to take out */
  strip: number;
}

export interface CalcInput {
  lines: readonly CalcLine[];
  shipping: number;
  discount?: { amount: number; eligible: readonly boolean[] };
  pricesIncludeTax: boolean;
  rounding: Rounding;
}

export interface Calculation {
  /** One for each line, after the discount */
  lines: Array<Part & { discount: number }>;
  /** Shipping, taxed in proportion to the goods */
  shipping: Part[];
  /** By rate, highest first */
  rates: Part[];
  /** Before the discount, in the price mode */
  subtotal: number;
  discount: number;
  shippingAmount: number;
  net: number;
  tax: number;
  total: number;
}

const stripped = (amount: number, rate: number) => (rate ? removeTax(amount, rate) : amount);

export function calculate({ lines, shipping, discount, pricesIncludeTax, rounding }: CalcInput): Calculation {
  const amounts = lines.map((line) => (pricesIncludeTax ? stripped(line.amount, line.strip) : line.amount));
  const subtotal = sumAmounts(amounts);

  const weights = amounts.map((amount, index) => (discount?.eligible[index] ? amount : 0));
  const reduction = Math.min(discount?.amount ?? 0, sumAmounts(weights));
  const discounts = allocate(reduction, weights);
  const goods = amounts.map((amount, index) => amount - discounts[index]!);

  // Shipping follows the goods: the share of each rate in them is its share in the shipping
  const groups = new Map<string, { rate: number; strip: number; amount: number }>();
  lines.forEach((line, index) => {
    const key = `${line.rate}:${line.strip}`;
    const group = groups.get(key) ?? { rate: line.rate, strip: line.strip, amount: 0 };
    group.amount += goods[index]!;
    groups.set(key, group);
  });
  let shares = [...groups.values()];
  if (shares.every((group) => group.amount === 0)) {
    // Everything is free: the highest rate
    const top = shares.sort((a, b) => b.rate + b.strip - a.rate - a.strip)[0] ?? { rate: 0, strip: 0, amount: 0 };
    shares = [{ ...top, amount: 1 }];
  }
  const shippingParts = shipping > 0
    ? allocate(shipping, shares.map((group) => group.amount))
      .map((amount, index) => ({ amount: pricesIncludeTax ? stripped(amount, shares[index]!.strip) : amount, rate: shares[index]!.rate }))
      .filter((part) => part.amount > 0)
    : [];

  const parts = [...goods.map((amount, index) => ({ amount, rate: lines[index]!.rate })), ...shippingParts];
  const taxOf = (amount: number, rate: number) => (pricesIncludeTax ? amount - removeTax(amount, rate) : percentOf(amount, rate));
  const taxes = parts.map((part) => taxOf(part.amount, part.rate));
  if (rounding === 'total') {
    // Rounded once per rate, then spread over its lines so that they still add up
    for (const rate of new Set(parts.map((part) => part.rate))) {
      const indexes = parts.flatMap((part, index) => (part.rate === rate ? [index] : []));
      const own = indexes.map((index) => parts[index]!.amount);
      const shared = allocate(taxOf(sumAmounts(own), rate), own);
      indexes.forEach((index, position) => { taxes[index] = shared[position]!; });
    }
  }
  const done: Part[] = parts.map(({ amount, rate }, index) => {
    const tax = taxes[index]!;
    return pricesIncludeTax ? { rate, net: amount - tax, tax, gross: amount } : { rate, net: amount, tax, gross: amount + tax };
  });

  const rates = sumByRate(done);
  return {
    lines: done.slice(0, goods.length).map((part, index) => ({ ...part, discount: discounts[index]! })),
    shipping: done.slice(goods.length),
    rates,
    subtotal,
    discount: reduction,
    shippingAmount: sumAmounts(shippingParts.map((part) => part.amount)),
    net: sumAmounts(rates.map((one) => one.net)),
    tax: sumAmounts(rates.map((one) => one.tax)),
    total: sumAmounts(rates.map((one) => one.gross)),
  };
}

export function sumByRate(parts: readonly Part[]): Part[] {
  const found = new Map<number, Part>();
  for (const part of parts) {
    const sum = found.get(part.rate) ?? { rate: part.rate, net: 0, tax: 0, gross: 0 };
    found.set(part.rate, { rate: part.rate, net: sum.net + part.net, tax: sum.tax + part.tax, gross: sum.gross + part.gross });
  }
  return [...found.values()].sort((a, b) => b.rate - a.rate);
}

/** What is left of each rate of an invoice after its corrections */
export function remainingByRate(invoice: readonly Part[], credits: readonly (readonly Part[])[]): Part[] {
  return invoice.map((part) => credits.flat().filter((one) => one.rate === part.rate).reduce(
    (left, one) => ({ rate: left.rate, net: left.net - one.net, tax: left.tax - one.tax, gross: left.gross - one.gross }), part));
}

/**
 * A correction of `amount` against what is left, spread over the rates in proportion. Correcting all
 * that is left takes exactly the net and tax that are left
 */
export function creditParts(remaining: readonly Part[], amount: number): Part[] {
  const shares = allocate(amount, remaining.map((part) => Math.max(part.gross, 0)));
  return remaining.flatMap((part, index) => {
    const gross = shares[index]!;
    if (!gross) return [];
    const tax = gross === part.gross ? part.tax : Math.round((part.tax * gross) / part.gross);
    return [{ rate: part.rate, net: gross - tax, tax, gross }];
  });
}

/** `19` or `7.7` */
export const rateText = (basisPoints: number) => String(basisPoints / 100);
