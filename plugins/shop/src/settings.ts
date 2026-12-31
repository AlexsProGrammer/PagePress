// The settings of the shop, and the units of weight and size. Stored are grams and millimetres

import type { z as Zod } from 'zod';

export const WEIGHT_UNITS = { g: 1, kg: 1000, lb: 453.59237 } as const;
export const SIZE_UNITS = { mm: 1, cm: 10, in: 25.4 } as const;

export interface ShopSettings {
  currency: string;
  locale: string;
  pricesIncludeTax: boolean;
  weightUnit: keyof typeof WEIGHT_UNITS;
  sizeUnit: keyof typeof SIZE_UNITS;
  /** Of the checkout and its emails */
  language: 'en' | 'de';
  /** Empty uses the text of the language */
  buttonText: string;
  legalNotice: string;
  cartPath: string;
  checkoutPath: string;
  termsPath: string;
  withdrawalPath: string;
  privacyPath: string;
  flatRateEnabled: boolean;
  /** In the smallest unit */
  flatRate: number;
  /** Shipping is free from this subtotal. 0 is never */
  freeShippingFrom: number;
  pickupEnabled: boolean;
  bankHolder: string;
  bankIban: string;
  bankBic: string;
  /** The country the shop is taxed in, and of the seller */
  taxHomeCountry: string;
  smallBusiness: boolean;
  oss: boolean;
  exportTaxFree: boolean;
  taxRounding: 'line' | 'total';
  sellerName: string;
  sellerStreet: string;
  sellerZip: string;
  sellerCity: string;
  sellerEmail: string;
  sellerPhone: string;
  sellerVatId: string;
  sellerTaxNumber: string;
  invoicePrefix: string;
  /** Empty uses the text of the language */
  smallBusinessNote: string;
  reverseChargeNote: string;
  exportNote: string;
  invoiceFooter: string;
  withdrawalFormPath: string;
  digitalConsent: string;
  downloadDays: number;
  downloadLimit: number;
}

export const toBase = (value: number, factor: number) => Math.round(value * factor);
export const fromBase = (value: number, factor: number) => Math.round((value / factor) * 1000) / 1000;

const isCurrency = (code: string) => Intl.supportedValuesOf('currency').includes(code);

export function settingsSchema(z: typeof Zod) {
  const path = z.string().max(200).regex(/^(\/[a-zA-Z0-9\-_/]*)?$/, 'A path of this site, such as /terms');
  const amount = z.number().int().min(0).max(100_000_000);
  const text = (max: number) => z.string().trim().max(max).default('');
  return z.object({
    currency: z.string().regex(/^[A-Z]{3}$/).refine(isCurrency, 'Unknown currency').default('EUR')
      .meta({ description: 'Three letters, such as EUR. Changing it does not convert prices' }),
    locale: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/).default('en').meta({ description: 'How prices are written, such as de-DE' }),
    pricesIncludeTax: z.boolean().default(true),
    weightUnit: z.enum(['g', 'kg', 'lb']).default('g'),
    sizeUnit: z.enum(['mm', 'cm', 'in']).default('cm'),
    language: z.enum(['en', 'de']).default('en'),
    buttonText: text(80),
    legalNotice: text(1000),
    cartPath: path.default('/cart'),
    checkoutPath: path.default('/checkout'),
    termsPath: path.default(''),
    withdrawalPath: path.default(''),
    privacyPath: path.default(''),
    flatRateEnabled: z.boolean().default(true),
    flatRate: amount.default(0),
    freeShippingFrom: amount.default(0),
    pickupEnabled: z.boolean().default(false),
    bankHolder: text(100),
    bankIban: text(50),
    bankBic: text(20),
    taxHomeCountry: z.string().regex(/^[A-Z]{2}$/).default('DE'),
    smallBusiness: z.boolean().default(false),
    oss: z.boolean().default(false),
    exportTaxFree: z.boolean().default(true),
    taxRounding: z.enum(['line', 'total']).default('line'),
    sellerName: text(200),
    sellerStreet: text(200),
    sellerZip: text(20),
    sellerCity: text(100),
    sellerEmail: z.string().trim().max(254).pipe(z.union([z.literal(''), z.email()])).default(''),
    sellerPhone: text(50),
    sellerVatId: text(30),
    sellerTaxNumber: text(30),
    invoicePrefix: z.string().trim().max(20).regex(/^[A-Za-z0-9\-_/]*$/).default('INV-'),
    smallBusinessNote: text(500),
    reverseChargeNote: text(500),
    exportNote: text(500),
    invoiceFooter: text(500),
    withdrawalFormPath: path.default('/withdraw'),
    digitalConsent: text(500),
    downloadDays: z.number().int().min(1).max(365).default(7),
    downloadLimit: z.number().int().min(1).max(100).default(5),
  });
}
