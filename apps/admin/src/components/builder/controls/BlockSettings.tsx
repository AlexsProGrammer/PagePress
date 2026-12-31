// The inspector of a block: its settings come from the controls of its definition

import { useNode } from '@craftjs/core';
import type { BlockDefinition, Props } from '@pagepress/blocks';
import { PluginBoundary } from '@/plugins/PluginBoundary';
import { usePluginStore } from '@/plugins/store';
import { ElementSettingsSidebar } from '../inspector/sidebar';
import { ControlRenderer } from './ControlRenderer';
import { CUSTOM_SETTINGS } from './customSettings';

export function BlockSettings({ block }: { block: BlockDefinition }) {
  const { actions: { setProp }, props } = useNode((node) => ({ props: node.data.props as Props }));
  const sections = usePluginStore((s) => s.sections)
    .filter((section) => !section.blocks || section.blocks.includes(block.name));
  const Custom = CUSTOM_SETTINGS[block.name];

  return (
    <ElementSettingsSidebar
      contentSettings={
        <div className="space-y-4">
          {Custom && <Custom props={props} setProp={setProp} />}
          {Object.entries(block.controls).map(([key, control]) => (
            <ControlRenderer key={key} name={key} control={control} block={block} props={props} setProp={setProp} />
          ))}
          {sections.map(({ pluginId, pluginName, id, title, component: Section }) => (
            <section key={`${pluginId}/${id}`} aria-label={title} className="space-y-2 border-t pt-2">
              <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
              <PluginBoundary pluginId={pluginId} pluginName={pluginName}>
                <Section block={block.name} props={props} setProp={setProp} />
              </PluginBoundary>
            </section>
          ))}
        </div>
      }
    />
  );
}
