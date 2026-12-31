// The narrow bar on the left and the panel it opens. Keys 1 to 5 open them too

import { Image as ImageIcon, LayoutTemplate, ListTree, Palette, Plus } from 'lucide-react';
import { useCan } from '@/hooks/useCan';
import { LEFT_PANELS, useBuilderLayoutStore, type LeftPanel } from '@/stores/builderLayout';
import { cn } from '@/lib/utils';
import { LucideByName } from '@/lib/lucide-by-name';
import { PluginBoundary } from '@/plugins/PluginBoundary';
import { usePluginStore } from '@/plugins/store';
import { AddPanel } from './panels/AddPanel';
import { MediaPanel } from './panels/MediaPanel';
import { TemplatesPanel } from './panels/TemplatesPanel';
import { ThemePanel } from './panels/ThemePanel';
import { StructureTree } from './StructureTree';
import { ResizeHandle } from './ResizeHandle';
import { t } from '@/i18n';

const ENTRIES: Record<(typeof LEFT_PANELS)[number], { label: string; icon: React.ElementType; Panel: React.ComponentType }> = {
  add: { label: t('Add'), icon: Plus, Panel: AddPanel },
  structure: { label: t('Structure'), icon: ListTree, Panel: StructureTree },
  templates: { label: t('Templates'), icon: LayoutTemplate, Panel: TemplatesPanel },
  media: { label: t('Media'), icon: ImageIcon, Panel: MediaPanel },
  theme: { label: t('Theme'), icon: Palette, Panel: ThemePanel },
};

export function LeftPanels() {
  const panel = useBuilderLayoutStore((s) => s.panel);
  const width = useBuilderLayoutStore((s) => s.leftWidth);
  const togglePanel = useBuilderLayoutStore((s) => s.togglePanel);
  const canEditTheme = useCan('theme.update');
  const canReadMedia = useCan('media.read');
  const panels = usePluginStore((s) => s.panels);
  const entries = [
    ...LEFT_PANELS.filter((id) => (id !== 'theme' || canEditTheme) && (id !== 'media' || canReadMedia))
      .map((id) => {
        const { label, icon, Panel } = ENTRIES[id];
        return { id: id as LeftPanel, label, icon, content: <Panel />, keys: String(LEFT_PANELS.indexOf(id) + 1) as string | undefined };
      }),
    ...panels.map(({ pluginId, pluginName, id, label, icon, component: Component }) => ({
      id: `plugin:${pluginId}/${id}` as LeftPanel,
      label,
      icon: (props: { className?: string }) => <LucideByName name={icon ?? 'puzzle'} {...props} />,
      content: <div className="h-full overflow-auto p-3"><PluginBoundary pluginId={pluginId} pluginName={pluginName}><Component /></PluginBoundary></div>,
      keys: undefined,
    })),
  ];
  const entry = entries.find((candidate) => candidate.id === panel) ?? null;
  const active = entry?.id ?? null;

  return (
    <>
      <nav aria-label={t('Builder panels')} className="flex w-16 shrink-0 flex-col items-center gap-1 border-r bg-background py-2">
        {entries.map(({ id, label, icon: Icon, keys }) => (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            aria-keyshortcuts={keys}
            title={keys ? `${label} (${keys})` : label}
            onClick={() => togglePanel(id)}
            className={cn(
              'flex w-14 flex-col items-center gap-1 rounded-md py-2 text-[10px] font-medium',
              active === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span className="max-w-full truncate">{label}</span>
          </button>
        ))}
      </nav>
      {entry && (
        <>
          <aside aria-label={entry.label} className="flex min-h-0 shrink-0 flex-col bg-background" style={{ width }}>
            <h2 className="border-b p-3 text-sm font-semibold">{entry.label}</h2>
            <div className="min-h-0 flex-1 overflow-hidden">{entry.content}</div>
          </aside>
          <ResizeHandle side="left" />
        </>
      )}
    </>
  );
}
