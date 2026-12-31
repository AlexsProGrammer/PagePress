import { z } from 'zod';
import { defineBlock, type ViewProps } from '../define.js';
import { safeHtml } from '../safety.js';
import { scalar, textProp } from '../values.js';

function View({ attrs, env, overlay, placeholder, data }: ViewProps & { data?: unknown }) {
  const html = typeof data === 'string' ? data : '';
  if (placeholder && !html) return <div {...attrs}>{overlay}{placeholder}</div>;
  return overlay
    ? <div {...attrs}>{overlay}<div className="pp-rich" dangerouslySetInnerHTML={safeHtml(env, 'rich', html)} /></div>
    : <div {...attrs} dangerouslySetInnerHTML={safeHtml(env, 'rich', html)} />;
}

/** The place of the rich text field of the entry, in a template */
export const EntryContent = defineBlock({
  name: 'EntryContent',
  version: 1,
  label: 'Entry Content',
  icon: 'FileText',
  category: 'advanced',
  palette: { id: 'entry-content', description: 'The text of the current entry' },
  defaults: { field: '', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ field: scalar }),
  controls: {
    field: { type: 'text', label: 'Field key', placeholder: 'The first rich text field' },
  },
  accepts: false,
  css: () => ({ root: { 'min-height': '24px' } }),
  load: async (props, ctx) => (await ctx.source?.('entryContent', { field: textProp(props.field, '') })) ?? '',
  View,
});
