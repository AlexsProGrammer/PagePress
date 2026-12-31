// PagePress v0.0.33 - 2026-12-30
// Link component settings panel with ElementSettingsSidebar

import { useNode } from '@craftjs/core';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ElementSettingsSidebar } from '../inspector/sidebar';
import { DynamicTagButton } from '../dynamic/DynamicTagButton';
import { BoundValueNotice, useBindingControl } from '../dynamic/BindingControl';
import type { DynamicBindings } from '@pagepress/types';
import type { LinkProps } from './Link';

/**
 * Content-specific settings for Link
 */
function LinkContentSettings({
  props,
  setProp,
}: {
  props: LinkProps & { dynamicBindings?: DynamicBindings };
  setProp: (cb: (props: LinkProps & { dynamicBindings?: DynamicBindings }) => void) => void;
}) {
  const text = useBindingControl(props, setProp, 'text');
  const href = useBindingControl(props, setProp, 'href');

  return (
    <div className="space-y-4">
      {/* Text */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Link Text</Label>
          <DynamicTagButton binding={text.binding} onBindingChange={text.onBindingChange} valueTypeFilter={['text']} />
        </div>
        {text.binding ? (
          <BoundValueNotice binding={text.binding} />
        ) : (
          <Input aria-label="Link Text"
            value={props.text || ''}
            onChange={(e) => setProp((p) => (p.text = e.target.value))}
            placeholder="Click here"
          />
        )}
      </div>

      {/* URL */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs">URL</Label>
          <DynamicTagButton binding={href.binding} onBindingChange={href.onBindingChange} valueTypeFilter={['url']} />
        </div>
        {href.binding ? (
          <BoundValueNotice binding={href.binding} />
        ) : (
          <Input aria-label="URL"
            value={props.href || ''}
            onChange={(e) => setProp((p) => (p.href = e.target.value))}
            placeholder="https://example.com"
          />
        )}
      </div>

      {/* Target */}
      <div className="space-y-2">
        <Label className="text-xs">Open In</Label>
        <Select
          value={props.target || '_self'}
          onValueChange={(value) => setProp((p: LinkProps) => (p.target = value as LinkProps['target']))}
        >
          <SelectTrigger aria-label="Open In">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_self">Same Window</SelectItem>
            <SelectItem value="_blank">New Window</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Underline */}
      <div className="space-y-2">
        <Label className="text-xs">Underline</Label>
        <Select
          value={props.underline || 'hover'}
          onValueChange={(value) => setProp((p: LinkProps) => (p.underline = value as LinkProps['underline']))}
        >
          <SelectTrigger aria-label="Underline">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="always">Always</SelectItem>
            <SelectItem value="hover">On Hover</SelectItem>
            <SelectItem value="none">Never</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Custom Classes */}
      <div className="space-y-2">
        <Label className="text-xs">Custom Classes</Label>
        <Input aria-label="Custom Classes"
          value={props.className || ''}
          onChange={(e) => setProp((p: LinkProps) => (p.className = e.target.value))}
          placeholder="Enter Tailwind classes..."
        />
      </div>
    </div>
  );
}

/**
 * Settings panel for Link component
 * All style tabs are available by default
 */
export function LinkSettings() {
  const {
    actions: { setProp },
    props,
  } = useNode((node) => ({
    props: node.data.props as LinkProps,
  }));

  return (
    <ElementSettingsSidebar
      contentSettings={
        <LinkContentSettings
          props={props}
          setProp={setProp}
        />
      }
    />
  );
}
