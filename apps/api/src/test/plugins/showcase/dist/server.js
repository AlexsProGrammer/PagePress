import { note } from './note.js';
export default {
  setup(pp) {
    const { z, react } = pp.libs;
    pp.blocks.register(note(react.createElement, z));
    pp.filters.on('page.head', (html) => `${html}<meta name="plugin" content="showcase">`);
    pp.settings.define(z.object({
      heading: z.string().default('Welcome').meta({ title: 'Heading', description: 'Shown on the first page' }),
      enabled: z.boolean().default(true),
      size: z.number().int().min(1).max(10).default(3),
      tone: z.enum(['calm', 'loud']).default('calm'),
      color: z.string().default('#000000').meta({ control: 'color' }),
      nested: z.object({ a: z.string() }).optional(),
    }));
  },
};
