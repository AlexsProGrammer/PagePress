export const note = (createElement, z) => ({
  name: 'showcase/note', version: 1, label: 'Note', icon: 'sticky-note', category: 'basic',
  palette: { id: 'showcase-note', description: 'A note of the plugin' },
  defaults: { text: 'A note of the plugin' }, schema: z.object({ text: z.string().optional() }),
  controls: { text: { type: 'text', label: 'Text' } }, accepts: false, css: () => ({ root: {} }),
  View: ({ props, attrs, overlay }) => createElement('p', attrs, overlay, String(props.text ?? '')),
});
