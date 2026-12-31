// A filter on another plugin: every testimonial says how long it takes to read

import type { z as Zod } from 'zod';
import type { Plugin } from '@pagepress/plugin-sdk';

// The filter belongs to the testimonials plugin; this is what it says about it
declare module '@pagepress/plugin-sdk' {
  interface FilterMap {
    'testimonials.quote': { value: string; ctx: { name: string } };
  }
}

export default {
  setup(pp) {
    const z = pp.libs.z as typeof Zod;
    pp.settings.define(z.object({
      wordsPerMinute: z.number().int().min(100).max(400).default(200).meta({ title: 'Words per minute' }),
    }));

    pp.filters.on('testimonials.quote', async (quote) => {
      const { wordsPerMinute } = await pp.settings.get();
      const minutes = Math.max(1, Math.ceil(quote.split(/\s+/).filter(Boolean).length / Number(wordsPerMinute)));
      return `${quote} (${minutes} min read)`;
    });
  },
} satisfies Plugin;
