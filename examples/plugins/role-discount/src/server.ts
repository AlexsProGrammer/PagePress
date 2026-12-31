// Changes prices through the hook of the shop: logged-in users of one role pay ten percent less

import type { z as Zod } from 'zod';
import type { Plugin } from '@pagepress/plugin-sdk';

// What the shop's hook carries. A plugin on its own declares the part it uses
declare module '@pagepress/plugin-sdk' {
  interface FilterMap {
    'shop.product.price': {
      value: { amount: number; currency: string; compareAmount: number | null };
      ctx: { viewer: { role: string } | null };
    };
  }
}

export default {
  setup(pp) {
    const z = pp.libs.z as typeof Zod;
    pp.settings.define(z.object({ role: z.string().max(40).default('editor').meta({ description: 'Who pays less' }) }));

    pp.filters.on('shop.product.price', async (price, { viewer }) => {
      const { role } = await pp.settings.get();
      if (!viewer || viewer.role !== role) return price;
      // Money stays a whole number of cents
      return { ...price, amount: Math.round((price.amount * 90) / 100), compareAmount: price.amount };
    });
  },
} satisfies Plugin;
