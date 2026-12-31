// The Theme panel: the site-wide colors, typography, elements, breakpoints and spacing

import { useEffect, useState } from 'react';
import { Component, Grid, Palette, Ruler, Type } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useGlobalSettingsStore } from '../../global/globalSettingsStore';
import { BreakpointsTab } from '../../global/tabs/BreakpointsTab';
import { ColorsTab } from '../../global/tabs/ColorsTab';
import { ElementsTab } from '../../global/tabs/ElementsTab';
import { SpacingTab } from '../../global/tabs/SpacingTab';
import { TypographyTab } from '../../global/tabs/TypographyTab';
import { t } from '@/i18n';

const TABS = [
  { id: 'colors', label: t('Colors'), icon: Palette, Content: ColorsTab },
  { id: 'typography', label: t('Typography'), icon: Type, Content: TypographyTab },
  { id: 'elements', label: t('Elements'), icon: Component, Content: ElementsTab },
  { id: 'breakpoints', label: t('Breakpoints'), icon: Grid, Content: BreakpointsTab },
  { id: 'spacing', label: t('Spacing'), icon: Ruler, Content: SpacingTab },
];

export function ThemePanel() {
  const [tab, setTab] = useState('colors');
  const { loadThemeSettings, themeSettings, isLoading, error } = useGlobalSettingsStore();

  useEffect(() => {
    if (!themeSettings) void loadThemeSettings();
  }, [themeSettings, loadThemeSettings]);

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex h-full min-h-0 flex-col">
      <TabsList className="mx-2 mt-2 grid grid-cols-5">
        {TABS.map(({ id, label, icon: Icon }) => (
          <TabsTrigger key={id} value={id} aria-label={label} title={label} className="px-1">
            <Icon className="size-4" aria-hidden="true" />
          </TabsTrigger>
        ))}
      </TabsList>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">
          {isLoading && <p role="status" className="py-8 text-center text-sm text-muted-foreground">{t('Loading...')}</p>}
          {error && <p role="alert" className="py-4 text-sm text-destructive">{error}</p>}
          {!isLoading && !error && TABS.map(({ id, Content }) => (
            <TabsContent key={id} value={id} className="m-0"><Content /></TabsContent>
          ))}
        </div>
      </ScrollArea>
    </Tabs>
  );
}
