// Several elements selected: the values they share, changed together

import { useEditor } from '@craftjs/core';
import { viewAt, type BreakpointName, type StyleBag } from '@pagepress/types';
import { ScrollArea } from '@/components/ui/scroll-area';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useBuilderStore } from '@/stores/builder';
import { useBreakpointStore } from '../../responsive/breakpointStore';
import { BackgroundSettingsTab } from '../styles/BackgroundSettingsTab';
import { LayoutSettingsTab } from '../styles/LayoutSettingsTab';
import { TypographySettingsTab } from '../styles/TypographySettingsTab';
import type { AdvancedStyling } from '../styles/types';
import { SettingsGroup } from './SettingsGroup';
import { common, editShared } from './sharedValues';
import type { StyleSourceResult } from './types';
import { t } from '@/i18n';

const LAYERS = ['advancedStyling', 'pseudoStateStyling', 'breakpointStyling'] as const;

export function MultiSettings() {
  const breakpoint = useBreakpointStore((s) => s.currentBreakpoint) as BreakpointName;
  const pseudoState = useBuilderStore((s) => s.pseudoState);
  const { actions, bags } = useEditor((state) => ({
    bags: [...state.events.selected]
      .filter((id) => id !== 'ROOT' && state.nodes[id])
      .map((id) => {
        const props = state.nodes[id]!.data.props;
        return {
          id,
          bag: {
            advancedStyling: props.advancedStyling,
            pseudoStateStyling: props.pseudoStateStyling,
            breakpointStyling: props.breakpointStyling,
          } as StyleBag,
        };
      }),
  }));

  const views = bags.map(({ bag }) => viewAt(bag, breakpoint, pseudoState) as AdvancedStyling);
  const shared = <K extends keyof AdvancedStyling>(category: K) =>
    (common(views.map((view) => view[category] ?? {})) ?? {}) as NonNullable<AdvancedStyling[K]>;

  const change = (category: keyof AdvancedStyling, after: unknown) => {
    const before = shared(category);
    bags.forEach(({ id, bag }, i) => {
      const next = editShared(bag, { breakpoint, pseudoState, category, before, after });
      (i === 0 ? actions : actions.history.merge()).setProp(id, (props: Record<string, unknown>) => {
        for (const key of LAYERS) {
          if (next[key] === undefined) delete props[key];
          else props[key] = next[key];
        }
      });
    });
  };

  const getStyleSource = (): StyleSourceResult => ({ source: 'default', isResponsive: false });

  return (
    <TooltipProvider>
      <ScrollArea className="h-full">
        <div className="space-y-2 p-3">
          <p className="text-sm text-muted-foreground">
            {t('{{count}} elements selected. A value you change here is set on all of them.', { count: bags.length })}
          </p>
          <SettingsGroup title={t('Layout, spacing and size')} defaultOpen>
            <LayoutSettingsTab value={shared('layout')} onChange={(v) => change('layout', v)} getStyleSource={getStyleSource} sections={['display', 'spacing', 'dimensions']} />
          </SettingsGroup>
          <SettingsGroup title={t('Text')} defaultOpen={false}>
            <TypographySettingsTab value={shared('typography')} onChange={(v) => change('typography', v)} getStyleSource={getStyleSource} />
          </SettingsGroup>
          <SettingsGroup title={t('Background')} defaultOpen={false}>
            <BackgroundSettingsTab value={shared('background')} onChange={(v) => change('background', v)} getStyleSource={getStyleSource} />
          </SettingsGroup>
        </div>
      </ScrollArea>
    </TooltipProvider>
  );
}
