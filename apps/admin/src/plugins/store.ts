// What the running plugins added to the admin. Filled once by loader.ts

import { create } from 'zustand';
import type { ComponentType } from 'react';
import type {
  AdminCommand, AdminNavItem, AdminPageDefinition, BuilderPanelDefinition, DashboardWidgetDefinition,
  InspectorSection, PageListColumn, EntryPanelDefinition,
} from '@pagepress/plugin-sdk/admin';

export interface Owner {
  pluginId: string;
  pluginName: string;
}

export interface Contributions {
  pages: Array<AdminPageDefinition & Owner>;
  navItems: Array<AdminNavItem & Owner>;
  widgets: Array<DashboardWidgetDefinition & Owner>;
  columns: Array<PageListColumn & Owner>;
  panels: Array<BuilderPanelDefinition & Owner>;
  sections: Array<InspectorSection & Owner>;
  commands: Array<AdminCommand & Owner>;
  settingsPages: Array<{ component: ComponentType } & Owner>;
  entryPanels: Array<EntryPanelDefinition & Owner>;
}

export const EMPTY: Contributions = {
  pages: [], navItems: [], widgets: [], columns: [], panels: [], sections: [], commands: [], settingsPages: [], entryPanels: [],
};

interface PluginState extends Contributions {
  ready: boolean;
  /** Plugins whose admin script did not load or start, with the reason */
  errors: Record<string, string>;
}

export const usePluginStore = create<PluginState>()(() => ({ ...EMPTY, ready: false, errors: {} }));

/** The address of a page of a plugin */
export const pluginPath = (pluginId: string, path: string) => `/ext/${pluginId}${path ? `/${path.replace(/^\/+/, '')}` : ''}`;

/** An entry without a permission is for everybody, one with it for those who have it */
export function mayUse(permissions: readonly string[] | undefined) {
  return (entry: { permission?: string; pluginId: string }) => {
    if (!entry.permission) return true;
    const full = entry.permission.includes('.') ? entry.permission : `${entry.pluginId}.${entry.permission}`;
    return !!permissions?.includes(full);
  };
}
