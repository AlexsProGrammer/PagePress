// The inspector on the right: the settings of the selected element

import { useEditor } from '@craftjs/core';
import { Box, CopyPlus, PanelRight, PanelRightClose, Settings, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useBuilderLayoutStore } from '@/stores/builderLayout';
import { MultiSettings } from '../inspector/sidebar/MultiSettings';
import { useBuilderContext } from '../context';
import { ResizeHandle } from './ResizeHandle';
import { t } from '@/i18n';

export function RightSidebar() {
  const open = useBuilderLayoutStore((s) => s.rightOpen);
  const width = useBuilderLayoutStore((s) => s.rightWidth);
  const setOpen = useBuilderLayoutStore((s) => s.setRightOpen);
  const { page, duplicateSelected, deleteSelected, wrapSelected } = useBuilderContext();

  const { selected, count, SettingsComponent } = useEditor((state) => {
    const [first] = state.events.selected;
    return {
      selected: first,
      count: state.events.selected.size,
      SettingsComponent: first ? state.nodes[first]?.related?.settings : undefined,
    };
  });

  const isRoot = selected === 'ROOT';
  // The outer box of a global element is not published, so there is nothing to set on it
  const isWrapper = page.type === 'global' && isRoot;

  if (!open) {
    return (
      <div className="flex w-12 flex-col items-center gap-2 border-l bg-background py-4">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('Open inspector')} onClick={() => setOpen(true)}>
              <PanelRight className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">{t('Open inspector')}</TooltipContent>
        </Tooltip>
      </div>
    );
  }

  return (
    <>
      <ResizeHandle side="right" />
      <aside aria-label={t('Inspector')} data-testid="inspector" className="flex min-h-0 shrink-0 flex-col border-l bg-background" style={{ width }}>
        <div className="flex items-center justify-between border-b p-3">
          <h2 className="text-sm font-semibold">{t('Inspector')}</h2>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('Close inspector')} onClick={() => setOpen(false)}>
            <PanelRightClose className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {count > 1 ? (
            <MultiSettings />
          ) : isWrapper ? (
            <p className="p-4 text-sm text-muted-foreground">
              {t('This outer box only holds the element while you edit it. Pages do not show it. Select an element inside it.')}
            </p>
          ) : selected && SettingsComponent ? (
            // A new inspector for every element
            <div key={selected} className="min-h-0 flex-1 overflow-hidden">
              <SettingsComponent />
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <div className="py-8 text-center text-muted-foreground">
                <Settings className="mx-auto mb-2 h-8 w-8 opacity-50" aria-hidden="true" />
                <p className="text-sm">{t('Select an element to edit its properties')}</p>
              </div>
            </div>
          )}
        </div>

        {selected && !isRoot && (
          <div className="flex shrink-0 gap-2 border-t p-3">
            <Button variant="outline" size="sm" className="flex-1" onClick={duplicateSelected}>
              <CopyPlus className="mr-1.5 h-3.5 w-3.5" />
              {t('Duplicate')}
            </Button>
            {count > 1 && (
              <Button variant="outline" size="sm" className="flex-1" onClick={wrapSelected}>
                <Box className="mr-1.5 h-3.5 w-3.5" />
                {t('Wrap')}
              </Button>
            )}
            <Button variant="destructive" size="sm" className="flex-1" onClick={deleteSelected}>
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              {t('Delete')}
            </Button>
          </div>
        )}
      </aside>
    </>
  );
}
