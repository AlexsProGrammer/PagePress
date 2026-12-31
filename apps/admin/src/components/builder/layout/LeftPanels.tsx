// The narrow bar on the left and the panel it opens. Keys 1 to 5 open them too

import { useEffect } from 'react';
import { Image as ImageIcon, LayoutTemplate, ListTree, Palette, Plus } from 'lucide-react';
import { useCan } from '@/hooks/useCan';
import { LEFT_PANELS, useBuilderLayoutStore, type LeftPanel } from '@/stores/builderLayout';
import { cn } from '@/lib/utils';
import { AddPanel } from './panels/AddPanel';
import { MediaPanel } from './panels/MediaPanel';
import { TemplatesPanel } from './panels/TemplatesPanel';
import { ThemePanel } from './panels/ThemePanel';
import { StructureTree } from './StructureTree';
import { ResizeHandle } from './ResizeHandle';
import { isTyping } from '../utils/isTyping';

const ENTRIES: Record<LeftPanel, { label: string; icon: React.ElementType; Panel: React.ComponentType }> = {
  add: { label: 'Add', icon: Plus, Panel: AddPanel },
  structure: { label: 'Structure', icon: ListTree, Panel: StructureTree },
  templates: { label: 'Templates', icon: LayoutTemplate, Panel: TemplatesPanel },
  media: { label: 'Media', icon: ImageIcon, Panel: MediaPanel },
  theme: { label: 'Theme', icon: Palette, Panel: ThemePanel },
};

export function LeftPanels() {
  const panel = useBuilderLayoutStore((s) => s.panel);
  const width = useBuilderLayoutStore((s) => s.leftWidth);
  const togglePanel = useBuilderLayoutStore((s) => s.togglePanel);
  const canEditTheme = useCan('theme.update');
  const canReadMedia = useCan('media.read');
  const allowed = LEFT_PANELS.filter((id) => (id !== 'theme' || canEditTheme) && (id !== 'media' || canReadMedia));
  const active = panel && allowed.includes(panel) ? panel : null;
  const entry = active ? ENTRIES[active] : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const id = LEFT_PANELS[Number(e.key) - 1];
      if (!id || (id === 'theme' && !canEditTheme) || (id === 'media' && !canReadMedia)) return;
      e.preventDefault();
      togglePanel(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePanel, canEditTheme, canReadMedia]);

  return (
    <>
      <nav aria-label="Builder panels" className="flex w-16 shrink-0 flex-col items-center gap-1 border-r bg-background py-2">
        {allowed.map((id) => {
          const { label, icon: Icon } = ENTRIES[id];
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              aria-keyshortcuts={String(LEFT_PANELS.indexOf(id) + 1)}
              title={`${label} (${LEFT_PANELS.indexOf(id) + 1})`}
              onClick={() => togglePanel(id)}
              className={cn(
                'flex w-14 flex-col items-center gap-1 rounded-md py-2 text-[10px] font-medium',
                active === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </nav>
      {entry && (
        <>
          <aside aria-label={entry.label} className="flex min-h-0 shrink-0 flex-col bg-background" style={{ width }}>
            <h2 className="border-b p-3 text-sm font-semibold">{entry.label}</h2>
            <div className="min-h-0 flex-1 overflow-hidden"><entry.Panel /></div>
          </aside>
          <ResizeHandle side="left" />
        </>
      )}
    </>
  );
}
