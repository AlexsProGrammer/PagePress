// Links to the same page in the other languages, or to their homepage. The server finds the addresses

import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { safeUrl } from '../safety.js';
import { scalar } from '../values.js';

export interface LanguageSwitcherData {
  items: Array<{ tag: string; name: string; url: string; current: boolean }>;
}

function View({ props, attrs, overlay, placeholder, data, env }: ViewProps & { data?: unknown }) {
  const items = (data as LanguageSwitcherData | undefined)?.items ?? [];
  return (
    <div {...attrs}>
      {overlay}
      {items.length === 0 ? placeholder : (
        <nav aria-label={env.text?.('Language') ?? 'Language'}>
          <ul>
            {items.map((item) => (
              <li key={item.tag}>
                <a href={safeUrl(item.url)} lang={item.tag} hrefLang={item.tag} aria-current={item.current ? 'true' : undefined}>
                  {props.showCodes ? item.tag.toUpperCase() : item.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

export const LanguageSwitcher = defineBlock({
  name: 'LanguageSwitcher',
  version: 1,
  label: 'Language Switcher',
  icon: 'Languages',
  category: 'advanced',
  palette: { id: 'language-switcher', description: 'Links to this page in the other languages' },
  defaults: { showCodes: false, className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ showCodes: scalar }),
  controls: {
    showCodes: { type: 'switch', label: 'Show the language codes' },
  },
  accepts: false,
  css: () => ({
    root: {},
    parts: {
      // Logical properties, so that right-to-left languages are mirrored
      ' ul': { 'display': 'flex', 'flex-wrap': 'wrap', 'column-gap': '12px', 'list-style': 'none', 'margin-block': '0', 'margin-inline': '0', 'padding-inline-start': '0' },
      ' a[aria-current]': { 'font-weight': '700' },
    },
  }),
  load: async (props, ctx) => ctx.source?.('languages', props),
  View,
});
