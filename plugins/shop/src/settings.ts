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
}

export const toBase = (value: number, factor: number) => Math.round(value * factor);
export const fromBase = (value: number, factor: number) => Math.round((value / factor) * 1000) / 1000;

const isCurrency = (code: string) => Intl.supportedValuesOf('currency').includes(code);

export function settingsSchema(z: typeof Zod) {
  return z.object({
    currency: z.string().regex(/^[A-Z]{3}$/).refine(isCurrency, 'Unknown currency').default('EUR')
      .meta({ description: 'Three letters, such as EUR. Changing it does not convert prices' }),
    locale: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/).default('en').meta({ description: 'How prices are written, such as de-DE' }),
    pricesIncludeTax: z.boolean().default(true),
    weightUnit: z.enum(['g', 'kg', 'lb']).default('g'),
    sizeUnit: z.enum(['mm', 'cm', 'in']).default('cm'),
  });
}
