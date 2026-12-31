// Calculation cases worked out by hand, then random carts that must always add up

import { describe, expect, it } from 'vitest';
import { allocate, calculate, creditParts, rateOn, remainingByRate, taxClassOf, treatmentFor, type CalcInput, type TaxRate } from '../src/tax.js';

const gross19 = (amount: number) => ({ amount, rate: 1900, strip: 0 });
const gross7 = (amount: number) => ({ amount, rate: 700, strip: 0 });
const free = (amount: number) => ({ amount, rate: 0, strip: 0 });
const exempt = (amount: number, strip: number) => ({ amount, rate: 0, strip });

type Case = [name: string, input: Partial<CalcInput> & Pick<CalcInput, 'lines'>, total: number, tax: number];
const gross: Partial<CalcInput> = {};
const net: Partial<CalcInput> = { pricesIncludeTax: false };
const perTotal: Partial<CalcInput> = { rounding: 'total' };
const off = (amount: number, eligible: boolean[]) => ({ discount: { amount, eligible } });

const cases: Case[] = [
  ['gross 19 %', { ...gross, lines: [gross19(11900)] }, 11900, 1900],
  ['gross 7 %', { lines: [gross7(10700)] }, 10700, 700],
  ['gross 19 % rounded', { lines: [gross19(1999)] }, 1999, 319],
  ['gross 7 % rounded', { lines: [gross7(999)] }, 999, 65],
  ['gross 0 %', { lines: [free(1000)] }, 1000, 0],
  ['gross 20 %', { lines: [{ amount: 100, rate: 2000, strip: 0 }] }, 100, 17],
  ['gross mixed rates', { lines: [gross19(11900), gross7(10700)] }, 22600, 2600],
  ['gross very large', { lines: [gross19(999_999_999)] }, 999_999_999, 159_663_865],
  ['net 19 %', { ...net, lines: [gross19(10000)] }, 11900, 1900],
  ['net 7 %', { ...net, lines: [gross7(10000)] }, 10700, 700],
  ['net 19 % rounded up', { ...net, lines: [gross19(105)] }, 125, 20],
  ['net half a cent goes up', { ...net, lines: [gross19(50)] }, 60, 10],
  ['net, rounded per line', { ...net, lines: [gross19(3), gross19(3), gross19(3)] }, 12, 3],
  ['net, rounded per total', { ...net, ...perTotal, lines: [gross19(3), gross19(3), gross19(3)] }, 11, 2],
  ['gross, rounded per line', { lines: [gross19(10), gross19(10), gross19(10)] }, 30, 6],
  ['gross, rounded per total', { ...perTotal, lines: [gross19(10), gross19(10), gross19(10)] }, 30, 5],
  ['shipping at one rate', { lines: [gross19(11900)], shipping: 595 }, 12495, 1995],
  ['shipping in proportion, gross', { lines: [gross19(11900), gross7(10700)], shipping: 1000 }, 23600, 2715],
  ['shipping in proportion, net', { ...net, lines: [gross19(10000), gross7(10000)], shipping: 1000 }, 23730, 2730],
  ['shipping with 0 % goods', { lines: [free(1000)], shipping: 500 }, 1500, 0],
  ['shipping with free goods takes the highest rate', { lines: [gross19(0), gross7(0)], shipping: 500 }, 500, 80],
  ['fixed coupon', { lines: [gross19(11900)], ...off(1000, [true]) }, 10900, 1740],
  ['coupon over three lines', { lines: [gross19(1000), gross19(1000), gross19(1000)], ...off(100, [true, true, true]) }, 2900, 462],
  ['coupon over mixed rates', { lines: [gross19(11900), gross7(10700)], ...off(1000, [true, true]) }, 21600, 2485],
  ['ten percent coupon', { lines: [gross19(11900)], ...off(1190, [true]) }, 10710, 1710],
  ['coupon plus shipping', { lines: [gross19(11900)], shipping: 595, ...off(1900, [true]) }, 10595, 1692],
  ['coupon larger than the goods', { lines: [gross19(500)], shipping: 490, ...off(1000, [true]) }, 490, 78],
  ['coupon for one product', { lines: [gross19(1000), gross7(2000)], ...off(500, [false, true]) }, 2500, 258],
  ['coupon, net prices', { ...net, lines: [gross19(10000)], ...off(1000, [true]) }, 10710, 1710],
  ['small business', { lines: [free(1190)], shipping: 500 }, 1690, 0],
  ['reverse charge takes the tax out of the price', { lines: [exempt(11900, 1900)], shipping: 595 }, 10500, 0],
  ['export with mixed rates', { lines: [exempt(11900, 1900), exempt(10700, 700)], shipping: 1000 }, 20887, 0],
  ['reverse charge with net prices', { ...net, lines: [exempt(10000, 1900)] }, 10000, 0],
];

const input = (some: Case[1]): CalcInput => ({ shipping: 0, pricesIncludeTax: true, rounding: 'line', ...some });

describe('calculation cases', () => {
  it.each(cases)('%s', (_name, some, total, tax) => {
    const result = calculate(input(some));
    expect({ total: result.total, tax: result.tax }).toEqual({ total, tax });
    expect(result.net).toBe(total - tax);
  });
});

describe('corrections', () => {
  const invoice = [{ rate: 1900, net: 10000, tax: 1900, gross: 11900 }, { rate: 700, net: 10000, tax: 700, gross: 10700 }];

  it('spreads a partial refund over the rates', () => {
    expect(creditParts(invoice, 2260)).toEqual([{ rate: 1900, net: 1000, tax: 190, gross: 1190 }, { rate: 700, net: 1000, tax: 70, gross: 1070 }]);
  });

  it('takes exactly what is left with the last one', () => {
    const first = creditParts(invoice, 999);
    const second = creditParts(remainingByRate(invoice, [first]), 7777);
    const rest = remainingByRate(invoice, [first, second]);
    const last = creditParts(rest, rest.reduce((sum, one) => sum + one.gross, 0));
    expect(remainingByRate(invoice, [first, second, last])).toEqual(invoice.map((one) => ({ rate: one.rate, net: 0, tax: 0, gross: 0 })));
  });

  it('rounds the tax of a small part', () => {
    expect(creditParts([{ rate: 1900, net: 84, tax: 16, gross: 100 }], 33)).toEqual([{ rate: 1900, net: 28, tax: 5, gross: 33 }]);
  });
});

describe('rules', () => {
  const rates: TaxRate[] = [
    { country: 'DE', taxClass: 'standard', rate: 1900, validFrom: '2007-01-01' },
    { country: 'DE', taxClass: 'standard', rate: 1600, validFrom: '2020-07-01' },
    { country: 'DE', taxClass: 'standard', rate: 1900, validFrom: '2021-01-01' },
  ];

  it('takes the rate of the day', () => {
    expect(['2006-12-31', '2020-06-30', '2020-07-01', '2021-01-01'].map((day) => rateOn(rates, 'DE', 'standard', day))).toEqual([null, 1900, 1600, 1900]);
    expect([rateOn(rates, 'DE', 'reduced', '2026-01-01'), rateOn(rates, 'DE', 'none', '2026-01-01')]).toEqual([null, 0]);
  });

  it('knows classes of its own and of WooCommerce, and refuses unknown ones', () => {
    expect(['standard', '', 'reduced-rate', 'zero-rate', 'luxury'].map(taxClassOf)).toEqual(['standard', 'standard', 'reduced', 'none', null]);
  });

  it('decides which tax applies', () => {
    const base = { smallBusiness: false, home: 'DE', destination: 'AT', oss: false, exportTaxFree: true, validVatId: false };
    expect(treatmentFor({ ...base, destination: 'DE' })).toEqual({ treatment: 'standard', country: 'DE' });
    expect(treatmentFor(base)).toEqual({ treatment: 'standard', country: 'DE' });
    expect(treatmentFor({ ...base, oss: true })).toEqual({ treatment: 'standard', country: 'AT' });
    expect(treatmentFor({ ...base, oss: true, validVatId: true })).toEqual({ treatment: 'reverse-charge', country: 'DE' });
    expect(treatmentFor({ ...base, destination: 'CH', validVatId: true })).toEqual({ treatment: 'export', country: 'DE' });
    expect(treatmentFor({ ...base, smallBusiness: true, validVatId: true })).toEqual({ treatment: 'small-business', country: 'DE' });
  });
});

describe('random carts', () => {
  // The same carts in every run
  let seed = 7;
  const random = (max: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % max;
  };

  it('always add up: lines, shipping, rates and total', () => {
    for (let run = 0; run < 3000; run++) {
      const pricesIncludeTax = random(2) === 0;
      const exemptAll = random(8) === 0;
      const lines = Array.from({ length: 1 + random(8) }, () => {
        const rate = [0, 700, 1900, 2000, 2550][random(5)]!;
        const amount = random(5) === 0 ? random(10) : random(1_000_000);
        return exemptAll ? { amount, rate: 0, strip: rate } : { amount, rate, strip: 0 };
      });
      const shipping = random(3) === 0 ? 0 : random(5000);
      const discount = random(2) === 0 ? { amount: random(500_000), eligible: lines.map(() => random(3) > 0) } : undefined;
      const result = calculate({ lines, shipping, discount, pricesIncludeTax, rounding: random(2) === 0 ? 'line' : 'total' });

      const parts = [...result.lines, ...result.shipping];
      const sum = (pick: (part: (typeof parts)[number]) => number) => parts.reduce((total, part) => total + pick(part), 0);
      expect([sum((p) => p.net), sum((p) => p.tax), sum((p) => p.gross)]).toEqual([result.net, result.tax, result.total]);
      expect(result.net + result.tax).toBe(result.total);
      expect(result.rates.reduce((total, one) => total + one.gross, 0)).toBe(result.total);
      expect(result.lines.reduce((total, line) => total + line.discount, 0)).toBe(result.discount);
      expect(result.total).toBe(result.subtotal - result.discount + result.shippingAmount + (pricesIncludeTax ? 0 : result.tax));
      for (const part of parts) {
        expect(part.net + part.tax).toBe(part.gross);
        expect(Math.min(part.net, part.tax, part.gross)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('never loses a cent when splitting', () => {
    for (let run = 0; run < 2000; run++) {
      const weights = Array.from({ length: 1 + random(10) }, () => random(10_000));
      const total = random(100_000);
      const parts = allocate(total, weights);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(weights.some(Boolean) ? total : 0);
    }
  });
});
