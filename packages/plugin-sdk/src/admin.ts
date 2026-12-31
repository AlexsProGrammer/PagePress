// The admin part of a plugin, dist/admin.js: `export default defineAdminPlugin({ setup(pp) { … } })`.
//
// The admin gives plugins its own React and its building blocks through an import map, so
// `react`, `react/jsx-runtime` and `@pagepress/plugin-sdk/admin` stay outside the bundle of a plugin.
// The components below exist only in the admin; here they are declared with their types

import type { ButtonHTMLAttributes, ComponentType, InputHTMLAttributes, ReactNode } from 'react';
import type { BlockDefinition, Props } from '@pagepress/blocks';
import type { Permission } from '@pagepress/types';

export interface AdminPageDefinition {
  /** Under /pp-admin/ext/<id>/. Empty for the first page of the plugin */
  path: string;
  title: string;
  component: ComponentType;
  permission?: Permission | string;
}

export interface AdminNavItem {
  label: string;
  /** A Lucide icon name */
  icon?: string;
  /** The `path` of a page of this plugin */
  page: string;
  permission?: Permission | string;
}

export interface DashboardWidgetDefinition {
  id: string;
  title: string;
  component: ComponentType;
  size?: 'half' | 'full';
  permission?: Permission | string;
}

/** A page of the list of pages, as the column gets it */
export interface ListedPage {
  id: string;
  title: string;
  slug: string;
  type: string;
  published: boolean;
}

export interface PageListColumn {
  id: string;
  header: string;
  cell: ComponentType<{ page: ListedPage }>;
}

export interface BuilderPanelDefinition {
  id: string;
  label: string;
  /** A Lucide icon name */
  icon?: string;
  component: ComponentType;
}

export interface InspectorSectionProps {
  block: string;
  props: Props;
  setProp: (change: (props: Props) => void) => void;
}

export interface InspectorSection {
  id: string;
  title: string;
  /** The names of the blocks it is shown for. All blocks without it */
  blocks?: string[];
  component: ComponentType<InspectorSectionProps>;
}

/** A card below the form of an entry of one content type. It saves its own data */
export interface EntryPanelDefinition {
  id: string;
  title: string;
  /** The slug of the content type */
  type: string;
  component: ComponentType<{ entryId: string }>;
  permission?: Permission | string;
}

export interface AdminCommand {
  id: string;
  label: string;
  run: (helpers: { navigate: (path: string) => void }) => void;
  permission?: Permission | string;
}

export interface AdminPluginContext {
  id: string;
  version: string;
  admin: {
    addPage: (page: AdminPageDefinition) => void;
    addNavItem: (item: AdminNavItem) => void;
    addDashboardWidget: (widget: DashboardWidgetDefinition) => void;
    addPageListColumn: (column: PageListColumn) => void;
    addBuilderPanel: (panel: BuilderPanelDefinition) => void;
    addInspectorSection: (section: InspectorSection) => void;
    addCommand: (command: AdminCommand) => void;
    addEntryPanel: (panel: EntryPanelDefinition) => void;
    /** Used instead of the settings page made from the schema */
    setSettingsPage: (component: ComponentType) => void;
  };
  /** The same definition as on the server. The name starts with the ID of the plugin */
  blocks: { register: (block: BlockDefinition) => void };
  /** The plugin's own routes, under /pp-admin/api/x/<id>. Answers are the `data` of the response */
  api: {
    get: <T = unknown>(path: string) => Promise<T>;
    post: <T = unknown>(path: string, body?: unknown) => Promise<T>;
    put: <T = unknown>(path: string, body?: unknown) => Promise<T>;
    delete: <T = unknown>(path: string) => Promise<T>;
  };
}

export interface AdminPlugin {
  setup: (pp: AdminPluginContext) => void | Promise<void>;
}

export function defineAdminPlugin(plugin: AdminPlugin): AdminPlugin {
  return plugin;
}

// ─── The building blocks of the admin ──────────────────────────────────

export interface Column<Row> {
  id: string;
  header?: string;
  label?: string;
  cell: (row: Row) => ReactNode;
  className?: string;
}

export declare const PageHeader: ComponentType<{ title: string; description?: ReactNode; children?: ReactNode }>;
export declare const DataTable: <Row>(props: {
  columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row) => string; loading?: boolean; empty: string;
}) => ReactNode;
export declare const EmptyState: ComponentType<{ title: string; children?: ReactNode }>;
export declare const ErrorState: ComponentType<{ message: string; onRetry?: () => void }>;
export declare const FormSection: ComponentType<{ title: string; description?: string; children: ReactNode }>;
export declare const SaveBar: ComponentType<{ dirty: boolean; saving: boolean; label?: string; onDiscard?: () => void }>;
export declare const Pagination: ComponentType<{ page: number; totalPages: number; onChange: (page: number) => void }>;
export declare const ConfirmDialog: ComponentType<{
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: ReactNode;
  confirmLabel: string; typedConfirmation?: string; busy?: boolean; onConfirm: () => void;
}>;
export declare const ListSkeleton: ComponentType<{ rows?: number }>;
export declare const Button: ComponentType<ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link'; loading?: boolean;
}>;
export declare const Input: ComponentType<InputHTMLAttributes<HTMLInputElement>>;
/** An address of a picture, typed in or chosen from the media library */
export declare const MediaField: ComponentType<{ label: string; value: string; onChange: (url: string) => void }>;
export declare const toast: { success: (message: string) => void; error: (message: string) => void };

// ─── Translations ──────────────────────────────────────────────────────

/** The language the user chose for the admin, such as `en` or `de` */
export declare const adminLanguage: string;
/** The text in that language. The English text is the key; `{{name}}` is filled from `values` */
export declare const t: (key: string, values?: Record<string, unknown>) => string;
/** The texts your plugin brings, by key. Call it at the start of `setup`. Texts of the admin are not replaced */
export declare const addTranslations: (language: string, texts: Record<string, string>) => void;
