// The inspector of a block: its settings come from the controls of its definition

import { useNode } from '@craftjs/core';
import type { BlockDefinition, Props } from '@pagepress/blocks';
import { ElementSettingsSidebar } from '../inspector/sidebar';
import { ControlRenderer } from './ControlRenderer';
import { CUSTOM_SETTINGS } from './customSettings';

export function BlockSettings({ block }: { block: BlockDefinition }) {
  const { actions: { setProp }, props } = useNode((node) => ({ props: node.data.props as Props }));
  const Custom = CUSTOM_SETTINGS[block.name];

  return (
    <ElementSettingsSidebar
      contentSettings={
        <div className="space-y-4">
          {Custom && <Custom props={props} setProp={setProp} />}
          {Object.entries(block.controls).map(([key, control]) => (
            <ControlRenderer key={key} name={key} control={control} block={block} props={props} setProp={setProp} />
          ))}
        </div>
      }
    />
  );
}
