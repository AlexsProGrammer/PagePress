// What an order costs: shipping, coupon and tax put together. The cart, the checkout and the order use
// this one, so that the customer sees what is stored

import type * as Drizzle from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { BatchItem } from 'drizzle-orm/batch';
import type { PluginContext } from '@pagepress/plugin-sdk';
import { percentOf, removeTax, sumAmounts } from './money.js';
import type { ShopSettings } from './settings.js';
import type { ShippingMethod, Zone } from './shipping.js';
import type { Delivery } from './store.js';
import { allocate, calculate, rateOn, taxClassOf, treatmentFor, type Calculation, type TaxRate, type Treatment } from './tax.js';
import type { CouponRow, Tables } from './tables.js';
import { checkVatId, cleanVatId, vatCountry, type VatCheck } from './vat.js';

export interface PriceLine {
  productId: string;
  variantId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  taxClass: string;
  weight: number;
  shippingClass: string;
  delivery: Delivery;
}

export interface Destination {
  /** Empty means the home country of the shop */
  country: string;
  postcode: string;
  vatId: string;
}

export type CouponProblem = 'invalid' | 'usedUp' | 'minimum';

export interface Quote {
  /** False when there is no tax rate for this order: it cannot be placed */
  possible: boolean;
  treatment: Treatment;
  country: string;
  calculation: Calculation | null;
  /** Without a calculation, in the price mode */
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  methods: Array<{ id: string; label: string; price: number }>;
  method: { id: string; label: string; price: number } | undefined;
  needsShipping: boolean;
  coupon: CouponRow | null;
  couponProblem: CouponProblem | null;
  vat: VatCheck | null;
}

export const today = () => new Date().toISOString().slice(0, 10);
export const normalizeCode = (code: string) => code.trim().toUpperCase();

export function createPricing(pp: PluginContext, tables: Tables, settings: () => Promise<ShopSettings>, shippingMethods: () => Promise<ShippingMethod[]>) {
  const { and, asc, count, eq } = pp.libs.drizzle as typeof Drizzle;
  const db = pp.db.orm as LibSQLDatabase;

  const rates = (): Promise<TaxRate[]> => db.select().from(tables.taxRates)
    .orderBy(asc(tables.taxRates.country), asc(tables.taxRates.taxClass), asc(tables.taxRates.validFrom));

  /** The whole list at once. Orders keep what they were calculated with */
  async function saveRates(list: TaxRate[]): Promise<void> {
    const keys = list.map((one) => `${one.country}:${one.taxClass}:${one.validFrom}`);
    if (new Set(keys).size !== keys.length) throw Object.assign(new Error('A rate is in the list twice'), { statusCode: 400 });
    const statements: BatchItem<'sqlite'>[] = [db.delete(tables.taxRates)];
    for (const one of list) statements.push(db.insert(tables.taxRates).values(one));
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  }

  async function zones(): Promise<Zone[]> {
    const [row] = await db.select().from(tables.config).where(eq(tables.config.name, 'zones'));
    return (row?.value as Zone[] | undefined) ?? [];
  }
  async function saveZones(value: Zone[]): Promise<void> {
    await db.insert(tables.config).values({ name: 'zones', value }).onConflictDoUpdate({ target: tables.config.name, set: { value } });
  }

  const taxIsSetUp = (config: ShopSettings, list: readonly TaxRate[]) => config.smallBusiness || list.some((one) => one.country === config.taxHomeCountry);

  /** Why a code cannot be used now, else the coupon */
  async function coupon(code: string, lines: readonly PriceLine[], subtotal: number, emailHash: string | null) {
    const [found] = await db.select().from(tables.coupons).where(eq(tables.coupons.code, normalizeCode(code)));
    const day = today();
    const eligible = lines.map((line) => !found?.productIds.length || found.productIds.includes(line.productId));
    if (!found || !found.active || (found.startsAt && day < found.startsAt) || (found.endsAt && day > found.endsAt) || !eligible.includes(true)) {
      return { coupon: null, problem: 'invalid' as const, eligible };
    }
    if (subtotal < found.minAmount) return { coupon: found, problem: 'minimum' as const, eligible };
    const used = async (only: ReturnType<typeof eq> | undefined) =>
      (await db.select({ total: count() }).from(tables.couponUses).where(and(eq(tables.couponUses.couponId, found.id), only)))[0]!.total;
    if ((found.maxUses > 0 && await used(undefined) >= found.maxUses)
      || (found.maxPerCustomer > 0 && emailHash && await used(eq(tables.couponUses.emailHash, emailHash)) >= found.maxPerCustomer)) {
      return { coupon: found, problem: 'usedUp' as const, eligible };
    }
    return { coupon: found, problem: null, eligible };
  }

  /**
   * `adjust` is what the filter `shop.cart.totals` made of subtotal and shipping: the difference is
   * spread over the lines
   */
  async function quote(
    lines: readonly PriceLine[],
    options: {
      destination: Destination; shippingId?: string; couponCode?: string; emailHash?: string | null;
      adjust?: (sums: { subtotal: number; shipping: number; total: number }, method: string) => Promise<{ subtotal: number; shipping: number; total: number }>;
    },
  ): Promise<Quote> {
    const config = await settings();
    const taxRates = await rates();
    const sent = lines.filter((line) => line.delivery === 'shipping');
    const needsShipping = sent.length > 0;
    let subtotal = sumAmounts(lines.map((line) => line.lineTotal));
    const country = options.destination.country || config.taxHomeCountry;

    const order = {
      subtotal, currency: config.currency, country, postcode: options.destination.postcode,
      weight: sent.reduce((sum, line) => sum + line.weight * line.quantity, 0),
      count: sent.reduce((sum, line) => sum + line.quantity, 0),
      classes: [...new Set(sent.map((line) => line.shippingClass).filter(Boolean))],
    };
    const methods = !needsShipping ? [] : (await shippingMethods()).flatMap((method) => {
      const price = method.price(order);
      return price === null ? [] : [{ id: method.id, label: method.label(config.language), price }];
    });
    const method = methods.find((one) => one.id === options.shippingId) ?? methods[0];
    let shipping = method?.price ?? 0;

    let amounts = lines.map((line) => line.lineTotal);
    if (options.adjust) {
      const result = await options.adjust({ subtotal, shipping, total: sumAmounts([subtotal, shipping]) }, method?.id ?? '');
      if (![result.subtotal, result.shipping, result.total].every((value) => Number.isSafeInteger(value) && value >= 0) || result.total < result.shipping) {
        throw Object.assign(new Error('A total could not be calculated'), { statusCode: 400 });
      }
      shipping = result.shipping;
      const goods = result.total - result.shipping;
      if (goods !== subtotal) {
        amounts = allocate(goods, amounts);
        subtotal = sumAmounts(amounts);
      }
    }

    const redeemed = options.couponCode?.trim() ? await coupon(options.couponCode, lines, subtotal, options.emailHash ?? null) : null;
    const usable = redeemed && !redeemed.problem ? redeemed.coupon : null;
    if (usable?.type === 'shipping') shipping = 0;

    const vatId = cleanVatId(options.destination.vatId);
    // Goods picked up stay at home
    const destination = method?.id === 'pickup' ? config.taxHomeCountry : country;
    const abroad = destination !== config.taxHomeCountry;
    const vat = vatId && abroad && !config.smallBusiness ? await checkVatId(vatId) : null;
    const { treatment, country: rateCountry } = treatmentFor({
      smallBusiness: config.smallBusiness, home: config.taxHomeCountry, destination, oss: config.oss,
      exportTaxFree: config.exportTaxFree, validVatId: !!vat?.valid && vatCountry(vat.id) === destination,
    });

    const exempt = treatment !== 'standard';
    const day = today();
    const setUp = taxIsSetUp(config, taxRates);
    let possible = setUp || config.pricesIncludeTax;
    const calcLines = lines.map((line, index) => {
      let rate = 0;
      let strip = 0;
      if (setUp && !config.smallBusiness) {
        const taxClass = taxClassOf(line.taxClass);
        // Exempt: the home tax in a price is taken out
        const found = taxClass && rateOn(taxRates, exempt ? config.taxHomeCountry : rateCountry, taxClass, day);
        if (found === null || found === undefined || !taxClass) possible = false;
        else if (exempt) strip = found;
        else rate = found;
      }
      return { amount: amounts[index]!, rate, strip };
    });

    // The amount of a coupon is taken off the goods it is for, never the shipping
    let discount: { amount: number; eligible: boolean[] } | undefined;
    if (usable && usable.type !== 'shipping') {
      const base = sumAmounts(calcLines.map((line, index) => (redeemed!.eligible[index]
        ? (config.pricesIncludeTax && line.strip ? removeTax(line.amount, line.strip) : line.amount) : 0)));
      discount = { amount: usable.type === 'percent' ? percentOf(base, usable.value) : Math.min(usable.value, base), eligible: redeemed!.eligible };
    }

    const calculation = possible ? calculate({
      lines: calcLines, shipping, discount, pricesIncludeTax: config.pricesIncludeTax, rounding: config.taxRounding,
    }) : null;

    return {
      possible,
      treatment: setUp ? treatment : 'untaxed',
      country: exempt ? config.taxHomeCountry : rateCountry,
      calculation,
      subtotal: calculation?.subtotal ?? subtotal,
      discount: calculation?.discount ?? 0,
      shipping: calculation?.shippingAmount ?? shipping,
      tax: setUp ? calculation?.tax ?? 0 : 0,
      total: calculation?.total ?? sumAmounts([subtotal, shipping]),
      methods,
      method,
      needsShipping,
      coupon: redeemed?.coupon ?? null,
      couponProblem: redeemed?.problem ?? null,
      vat,
    };
  }

  return { rates, saveRates, zones, saveZones, quote, taxIsSetUp: async () => taxIsSetUp(await settings(), await rates()) };
}

export type Pricing = ReturnType<typeof createPricing>;
