// Settings a block brings on top of its controls, for special cases

import type { ComponentType } from 'react';
import { Element, useEditor, useNode } from '@craftjs/core';
import { Braces, Code2, Palette } from 'lucide-react';
import type { Props } from '@pagepress/blocks';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useCan } from '@/hooks/useCan';
import { useCodePanelStore } from '../code/codePanelStore';
import { CodeLockedNotice } from '../editor/CodeLockedNotice';
import { componentResolver } from '../resolver';
import type { SetProp } from './ControlRenderer';
import { LoopSettings } from './LoopSettings';
import { MenuSettings } from './MenuSettings';
import { TableSettings } from './TableSettings';
import { t } from '@/i18n';

type CustomSettings = ComponentType<{ props: Props; setProp: SetProp }>;

const WIDTH_PRESETS = [
  { label: t('Auto'), value: 'auto' }, { label: '1/4', value: '25%' }, { label: '1/3', value: '33.33%' },
  { label: '1/2', value: '50%' }, { label: '2/3', value: '66.66%' }, { label: '3/4', value: '75%' },
  { label: t('Full'), value: '100%' },
];

function ColumnPresets({ props, setProp }: { props: Props; setProp: SetProp }) {
  return (
    <div className="space-y-2">
      <Label className="text-xs font-medium">{t('Width Presets')}</Label>
      <div className="flex flex-wrap gap-1">
        {WIDTH_PRESETS.map((preset) => (
          <Button
            key={preset.value}
            variant={props.width === preset.value ? 'secondary' : 'outline'}
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setProp((p) => { p.width = preset.value; })}
          >
            {preset.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

const ROW_PRESETS = [
  { label: t('2 Equal'), icon: '▌▐', widths: ['50%', '50%'] },
  { label: t('3 Equal'), icon: '▌▐▐', widths: ['33.33%', '33.33%', '33.33%'] },
  { label: t('4 Equal'), icon: '▌▐▐▐', widths: ['25%', '25%', '25%', '25%'] },
  { label: '1/3 + 2/3', icon: '▌▐▐', widths: ['33.33%', '66.66%'] },
  { label: '2/3 + 1/3', icon: '▐▐▌', widths: ['66.66%', '33.33%'] },
  { label: '1/4 + 3/4', icon: '▌▐▐▐', widths: ['25%', '75%'] },
  { label: '1/4 + 1/2 + 1/4', icon: '▌▐▐▌', widths: ['25%', '50%', '25%'] },
];

function RowPresets() {
  const { id } = useNode((node) => ({ id: node.id }));
  const { actions, query } = useEditor();

  // Replaces the existing columns
  const apply = (widths: string[]) => {
    for (const child of [...(query.node(id).get().data.nodes ?? [])]) {
      try {
        actions.delete(child);
      } catch {
        // The child may be gone already
      }
    }
    for (const width of widths) {
      const tree = query.parseReactElement(
        <Element is={componentResolver.Column} canvas width={width} padding="16px" backgroundColor="transparent" />,
      ).toNodeTree();
      actions.addNodeTree(tree, id);
    }
  };

  return (
    <div className="space-y-2">
      <Label className="text-xs font-medium">{t('Column Presets')}</Label>
      <div className="grid grid-cols-2 gap-2">
        {ROW_PRESETS.map((preset) => (
          <Button key={preset.label} variant="outline" size="sm" className="h-auto py-2 flex flex-col gap-1" onClick={() => apply(preset.widths)}>
            <span className="text-lg font-mono tracking-tight">{preset.icon}</span>
            <span className="text-[10px] text-muted-foreground">{preset.label}</span>
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t('Click a preset to create columns. Existing columns will be replaced.')}</p>
    </div>
  );
}

const CODE_BUTTONS = [
  { tab: 'html', label: t('HTML'), icon: Code2 },
  { tab: 'css', label: t('CSS'), icon: Palette },
  { tab: 'javascript', label: t('JS'), icon: Braces },
] as const;

/** The code itself is written in the code panel */
function CodeButtons() {
  const canWriteCode = useCan('code.write');
  const openCode = useCodePanelStore((s) => s.open);
  const { id } = useNode((node) => ({ id: node.id }));

  return (
    <>
      {!canWriteCode && <CodeLockedNotice />}
      <div className="space-y-2">
        <Label className="text-xs">{t('Code')}</Label>
        <div className="grid grid-cols-3 gap-1">
          {CODE_BUTTONS.map(({ tab, label, icon: Icon }) => (
            <Button key={tab} variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={() => openCode({ kind: 'block', nodeId: id }, tab)}>
              <Icon className="h-3 w-3" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t('HTML and CSS show on the canvas as you type. JavaScript runs on the website, and here when you click Run.')}
        </p>
      </div>
    </>
  );
}

export const CUSTOM_SETTINGS: Record<string, CustomSettings> = {
  QueryLoop: LoopSettings,
  NavMenu: MenuSettings,
  Table: TableSettings,
  Column: ColumnPresets,
  Row: RowPresets,
  HTMLBlock: CodeButtons,
};
