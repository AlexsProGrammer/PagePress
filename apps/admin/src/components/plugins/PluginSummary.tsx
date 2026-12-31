// What a plugin brings, as it says itself, shown before it is installed or activated

import type { PluginDetails } from '@/api/plugins';
import { t } from '@/i18n';

export function PluginSummary({ plugin }: { plugin: PluginDetails }) {
  const needs = Object.entries(plugin.requires.plugins ?? {}).map(([id, range]) => `${id} ${range}`);
  if (plugin.requires.pagepress) needs.unshift(`PagePress ${plugin.requires.pagepress}`);
  const parts: Array<[string, string[]]> = [
    [t('Blocks'), plugin.provides.blocks],
    [t('Admin pages'), plugin.provides.adminPages],
    [t('Tables'), plugin.provides.tables],
    [t('Permissions'), plugin.permissions],
    [t('Hooks used'), plugin.provides.hooks],
    [t('Needs'), needs],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {parts.map(([label, values]) => (
        <div key={label} className="contents">
          <dt className="font-medium">{label}</dt>
          <dd className="min-w-0 break-words text-muted-foreground">{values.join(', ') || t('None listed')}</dd>
        </div>
      ))}
    </dl>
  );
}
