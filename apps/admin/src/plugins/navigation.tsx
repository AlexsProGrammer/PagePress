// The entries of plugins in the navigation

import { useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { NavigationEntry } from '@/app/navigation';
import { LucideByName } from '@/lib/lucide-by-name';
import { useAuthStore } from '@/stores/auth';
import { mayUse, pluginPath, usePluginStore } from './store';

const iconOf = (name: string) =>
  ((props: { className?: string }) => <LucideByName name={name} {...props} />) as unknown as LucideIcon;

export function usePluginNavigation(): NavigationEntry[] {
  const items = usePluginStore((state) => state.navItems);
  const permissions = useAuthStore((state) => state.user?.permissions);
  return useMemo(() => items.filter(mayUse(permissions)).map((item, index) => ({
    id: `plugin-${item.pluginId}-${index}`,
    label: item.label,
    icon: iconOf(item.icon ?? 'puzzle'),
    path: pluginPath(item.pluginId, item.page),
    group: 'extend' as const,
    order: 100 + index,
  })), [items, permissions]);
}
