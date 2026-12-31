// Prices: whole cents, rounded in one place

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { addTax, amountText, discount, formatMoney, lineTotal, parseAmount, percentOf, removeTax, sumAmounts } from '../src/money.js';
import { combinations } from '../src/options.js';

describe('money', () => {
  it('reads prices in the usual ways, without decimals in between', () => {
    const read = ['19.99', '19,99', '1.999,50', '1,999.50', '1,999', '0.1', '.5', '€ 12', '0.125', '0,005', '5'];
    expect(read.map((text) => parseAmount(text))).toEqual([1999, 1999, 199950, 199950, 199900, 10, 50, 1200, 13, 1, 500]);
    for (const bad of ['', 'abc', '-1', '1e3', '12a']) expect(parseAmount(bad)).toBeNull();
    expect(parseAmount('1234', 0)).toBe(1234);
    expect(parseAmount('99999999999999999')).toBeNull();
  });

  it('rounds half up, and keeps many small amounts exact', () => {
    expect(percentOf(5, 1000)).toBe(1);
    expect(percentOf(4, 1000)).toBe(0);
    expect(discount(1999, 1000)).toBe(1799);
    expect(addTax(1999, 1900)).toBe(2379);
    expect(removeTax(2379, 1900)).toBe(1999);
    // 0.1 + 0.2 as decimals would not be 0.3
    expect(sumAmounts(Array.from({ length: 100_000 }, () => 10))).toBe(1_000_000);
    expect(lineTotal(1, 1_000_000)).toBe(1_000_000);
  });

  it('handles nothing and very large values', () => {
    expect(amountText(0)).toBe('0.00');
    expect(amountText(5)).toBe('0.05');
    expect(amountText(5, 0)).toBe('5');
    expect(addTax(0, 1900)).toBe(0);
    expect(percentOf(9_000_000_000_000, 1900)).toBe(1_710_000_000_000);
    expect(() => lineTotal(Number.MAX_SAFE_INTEGER, 2)).toThrow(/too large/);
    expect(formatMoney({ amount: 0, currency: 'EUR' })).toBe('€0.00');
    expect(formatMoney({ amount: 123456789, currency: 'EUR' }, 'de-DE')).toMatch(/1\.234\.567,89/);
    expect(formatMoney({ amount: 500, currency: 'JPY' })).toBe('¥500');
  });

  it('combines options, up to a limit', () => {
    expect(combinations([])).toEqual([{}]);
    expect(combinations([{ name: 'Size', values: ['S', 'M'] }, { name: 'Colour', values: ['Red'] }]))
      .toEqual([{ Size: 'S', Colour: 'Red' }, { Size: 'M', Colour: 'Red' }]);
    const many = Array.from({ length: 11 }, (_v, i) => String(i));
    expect(() => combinations([{ name: 'A', values: many }, { name: 'B', values: many }])).toThrow(/100/);
  });
});

describe('the plugin', () => {
  it('imports nothing from the core', () => {
    const script = fileURLToPath(new URL('../check-imports.mjs', import.meta.url));
    expect(() => execFileSync(process.execPath, [script])).not.toThrow();
  });
});
