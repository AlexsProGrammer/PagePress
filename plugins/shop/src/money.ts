// The one place that reads, calculates and writes prices. Money is a whole number of the smallest
// unit (cents) with its currency, never a decimal

export interface Money {
  amount: number;
  currency: string;
}

/** 2 for EUR, 0 for JPY */
export function decimalsOf(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

function safe(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new RangeError('The amount is too large');
  return number;
}

/** Half is rounded up. Amounts are never negative here */
const divide = (value: bigint, by: bigint) => (value * 2n + by) / (by * 2n);

/**
 * `19,99`, `1.999,00` or `1,999.00` as cents. Returns null for anything that is not a price
 */
export function parseAmount(text: string, decimals = 2): number | null {
  const compact = text.replace(/[\s'\u00a0]|[€$£¥]/g, '');
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(compact)) return null;
  const last = Math.max(compact.lastIndexOf('.'), compact.lastIndexOf(','));
  let whole = compact;
  let fraction = '';
  if (last >= 0) {
    const after = compact.slice(last + 1);
    const before = compact.slice(0, last);
    const single = !/[.,]/.test(before);
    // `1,999` groups thousands; `19,9`, `0.125` and `1.999,50` have decimals
    const decimal = single ? after.length !== 3 || before === '0' || before === '' || decimals === 3
      : compact[last] !== compact[before.search(/[.,]/)];
    if (decimal) {
      whole = before;
      fraction = after;
    }
  }
  const digits = whole.replace(/[.,]/g, '') || '0';
  if (digits.length > 15 || fraction.length > 12) return null;
  const scaled = BigInt(digits + fraction);
  const amount = fraction.length <= decimals
    ? scaled * 10n ** BigInt(decimals - fraction.length)
    : divide(scaled, 10n ** BigInt(fraction.length - decimals));
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

/** `1999` as `19.99`, for files and inputs */
export function amountText(amount: number, decimals = 2): string {
  const digits = String(Math.abs(amount)).padStart(decimals + 1, '0');
  const sign = amount < 0 ? '-' : '';
  return decimals ? `${sign}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : `${sign}${digits}`;
}

export function formatMoney({ amount, currency }: Money, locale = 'en'): string {
  const value = Number(amountText(amount, decimalsOf(currency)));
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value);
  } catch {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).format(value);
  }
}

export const lineTotal = (amount: number, quantity: number) => safe(BigInt(amount) * BigInt(quantity));
export const sumAmounts = (amounts: readonly number[]) => safe(amounts.reduce((sum, one) => sum + BigInt(one), 0n));

/** Rates are in basis points: 19 % is 1900 */
export const percentOf = (amount: number, basisPoints: number) => safe(divide(BigInt(amount) * BigInt(basisPoints), 10_000n));
export const discount = (amount: number, basisPoints: number) => amount - percentOf(amount, basisPoints);
export const addTax = (net: number, basisPoints: number) => safe(BigInt(net) + BigInt(percentOf(net, basisPoints)));
export const removeTax = (gross: number, basisPoints: number) =>
  safe(divide(BigInt(gross) * 10_000n, BigInt(10_000 + basisPoints)));
