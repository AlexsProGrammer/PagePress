// The navigation of the admin as data. The sidebar and the command palette are built from it

import {
  Activity, ArrowLeftRight, Blocks, Code, CornerUpRight, FileText, House, Inbox, Image, LayoutTemplate, Mail, Menu, Newspaper, Puzzle, Settings, Shapes, ShieldCheck, Trash2, UserRound, Users, Webhook,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@pagepress/types';

export const NAVIGATION_GROUPS = [
  { id: 'top', label: null },
  { id: 'content', label: 'Content' },
  { id: 'design', label: 'Design' },
  { id: 'extend', label: 'Extend' },
  { id: 'system', label: 'System' },
] as const;

export type NavigationGroup = typeof NAVIGATION_GROUPS[number]['id'];

export interface NavigationEntry {
  id: string;
  label: string;
  icon: LucideIcon;
  path: string;
  group: NavigationGroup;
  /** Position within the group */
  order: number;
  /** What the page needs to be useful */
  permission?: Permission;
  superAdmin?: boolean;
}

/** An entry appears only once its page exists */
export const NAVIGATION: readonly NavigationEntry[] = [
  { id: 'home', label: 'Home', icon: House, path: '/dashboard', group: 'top', order: 10 },
  { id: 'pages', label: 'Pages', icon: FileText, path: '/pages', group: 'content', order: 10, permission: 'pages.read' },
  { id: 'posts', label: 'Posts', icon: Newspaper, path: '/posts', group: 'content', order: 20, permission: 'content.post.read' },
  { id: 'media', label: 'Media', icon: Image, path: '/media', group: 'content', order: 30, permission: 'media.read' },
  { id: 'redirects', label: 'Redirects', icon: CornerUpRight, path: '/redirects', group: 'content', order: 40, permission: 'pages.read' },
  { id: 'forms', label: 'Form messages', icon: Inbox, path: '/forms', group: 'content', order: 45, permission: 'forms.read' },
  { id: 'members', label: 'Members', icon: UserRound, path: '/members', group: 'content', order: 46, permission: 'members.read' },
  { id: 'trash', label: 'Trash', icon: Trash2, path: '/trash', group: 'content', order: 50, permission: 'pages.delete' },
  { id: 'types', label: 'Content types', icon: Shapes, path: '/types', group: 'design', order: 20, permission: 'types.manage' },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate, path: '/templates', group: 'design', order: 10, permission: 'templates.read' },
  { id: 'menus', label: 'Menus', icon: Menu, path: '/menus', group: 'design', order: 30, permission: 'menus.update' },
  { id: 'scripts', label: 'Scripts', icon: Code, path: '/scripts', group: 'extend', order: 20, permission: 'code.write' },
  { id: 'plugins', label: 'Plugins', icon: Puzzle, path: '/plugins', group: 'extend', order: 10, superAdmin: true },
  { id: 'developers', label: 'API and webhooks', icon: Webhook, path: '/developers', group: 'extend', order: 30, permission: 'api.manage' },
  { id: 'transfer', label: 'Import and export', icon: ArrowLeftRight, path: '/transfer', group: 'system', order: 16, permission: 'site.transfer' },
  { id: 'settings', label: 'Settings', icon: Settings, path: '/settings', group: 'system', order: 10, permission: 'settings.read' },
  { id: 'email', label: 'Email', icon: Mail, path: '/email', group: 'system', order: 15, superAdmin: true },
  { id: 'users', label: 'Users', icon: Users, path: '/users', group: 'system', order: 20, permission: 'users.read' },
  { id: 'roles', label: 'Roles', icon: ShieldCheck, path: '/roles', group: 'system', order: 30, permission: 'roles.read' },
  { id: 'activity', label: 'Activity', icon: Activity, path: '/activity-logs', group: 'system', order: 40, permission: 'logs.read' },
];

export const BRAND_ICON: LucideIcon = Blocks;

export function allowedBy(permissions: readonly Permission[] | undefined, superAdmin = false) {
  return (entry: { permission?: Permission; superAdmin?: boolean }) =>
    (!entry.superAdmin || superAdmin) && (!entry.permission || !!permissions?.includes(entry.permission));
}

/** The groups that have at least one entry for these permissions, in order */
export function visibleNavigation(
  permissions: readonly Permission[] | undefined,
  superAdmin = false,
  /** Entries of plugins, already filtered */
  more: readonly NavigationEntry[] = [],
) {
  const entries = [...NAVIGATION.filter(allowedBy(permissions, superAdmin)), ...more];
  return NAVIGATION_GROUPS
    .map((group) => ({
      ...group,
      entries: entries.filter((entry) => entry.group === group.id).sort((a, b) => a.order - b.order),
    }))
    .filter((group) => group.entries.length > 0);
}
