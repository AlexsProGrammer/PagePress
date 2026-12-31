import { createElement as h } from 'react';
import { defineAdminPlugin, PageHeader } from '@pagepress/plugin-sdk/admin';

// The same block as in note.js; a built plugin has both bundled
const zod = { object: () => ({ shape: {}, safeParse: (value) => ({ success: true, data: value }) }) };

export default defineAdminPlugin({
  setup(pp) {
    pp.blocks.register({
      name: 'showcase/note', version: 1, label: 'Note', icon: 'sticky-note', category: 'basic',
      palette: { id: 'showcase-note', description: 'A note of the plugin' },
      defaults: { text: 'A note of the plugin' }, schema: zod.object(),
      controls: { text: { type: 'text', label: 'Text' } }, accepts: false, css: () => ({ root: {} }),
      View: ({ props, attrs, overlay }) => h('p', attrs, overlay, String(props.text ?? '')),
    });
    pp.admin.addPage({ path: '', title: 'Showcase', component: () => h(PageHeader, { title: 'Showcase page' }) });
    pp.admin.addPage({ path: 'broken', title: 'Broken page', component: () => { throw new Error('This page is broken on purpose'); } });
    pp.admin.addNavItem({ label: 'Showcase', icon: 'sparkles', page: '' });
    pp.admin.addNavItem({ label: 'Broken page', page: 'broken' });
    pp.admin.addDashboardWidget({ id: 'hello', title: 'Showcase widget', component: () => h('p', null, 'Hello from the plugin') });
    pp.admin.addPageListColumn({ id: 'letters', header: 'Letters', cell: ({ page }) => h('span', null, String(page.title.length)) });
  },
});
