// A hook and a settings page: the text is set in the admin and written at the top of every page

import type { z as Zod } from 'zod';
import type { Plugin } from '@pagepress/plugin-sdk';

const escapeHtml = (text: string) => text
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export default {
  setup(pp) {
    const z = pp.libs.z as typeof Zod;
    pp.settings.define(z.object({
      enabled: z.boolean().default(true).meta({ title: 'Show the bar' }),
      text: z.string().max(200).default('').meta({ title: 'Text', description: 'Nothing is shown while it is empty' }),
      background: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#1d4ed8').meta({ control: 'color' }),
    }));

    pp.filters.on('page.bodyStart', async (html) => {
      const { enabled, text, background } = await pp.settings.get();
      if (!enabled || !text) return html;
      // What a person typed is never written into the page as it is
      return `${html}<div class="pp-announcement" style="background:${escapeHtml(String(background))}">${escapeHtml(String(text))}</div>`;
    });
  },
} satisfies Plugin;
