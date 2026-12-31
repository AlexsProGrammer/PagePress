# The admin part

```tsx
import { defineAdminPlugin, PageHeader } from '@pagepress/plugin-sdk/admin';

export default defineAdminPlugin({
  setup(pp) {
    pp.admin.addPage({ path: '', title: 'Reviews', component: () => <PageHeader title="Reviews" /> });
    pp.admin.addNavItem({ label: 'Reviews', icon: 'star', page: '' });
  },
});
```

| Call | Adds |
|---|---|
| `addPage({ path, title, component, permission })` | a page under `/pp-admin/ext/<id>/<path>` |
| `addNavItem({ label, icon, page, permission })` | an entry under "Extend" in the sidebar |
| `addDashboardWidget({ id, title, component, size, permission })` | a card on the dashboard |
| `addPageListColumn({ id, header, cell })` | a column in the list of pages |
| `addBuilderPanel({ id, label, icon, component })` | a panel in the builder |
| `addInspectorSection({ id, title, blocks, component })` | a section below the settings of an element |
| `addEntryPanel({ id, title, type, component, permission })` | a card below the form of an entry of that type |
| `addCommand({ id, label, run, permission })` | a command for Ctrl+K |
| `setSettingsPage(component)` | your own settings page instead of the one from the schema |

A short permission such as `manage` is one of your plugin. It only hides the entry: **your routes must check it**, which `pp.routes.add({ permission })` does. `pp.api.get/post/put/delete` calls your routes.

Use the building blocks of the admin, so that your pages look like the rest: `PageHeader`, `DataTable`, `EmptyState`, `ErrorState`, `FormSection`, `SaveBar`, `Pagination`, `ConfirmDialog`, `ListSkeleton`, `Button`, `Input`, `MediaField`, `toast`. Tailwind classes work only if the admin already uses them; put your own styles into `client.css` with a class prefix.

A component that throws shows an error card with "Details" and "Deactivate"; the rest of the admin keeps working.
