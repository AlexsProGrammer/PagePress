// PagePress v0.0.11 - 2025-12-04
// Code Block component settings panel (HTML, CSS, JavaScript) 

import { useNode } from '@craftjs/core';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Button } from '@/components/ui/button';
import { useCodePanelStore } from '../code/codePanelStore';
import { ElementSettingsSidebar } from '../inspector/sidebar';
import { CodeLockedNotice } from '../editor/CodeLockedNotice';
import { useCan } from '@/hooks/useCan';
import type { HTMLBlockProps } from '../types';
import { Code2, Palette, Braces } from 'lucide-react';

const CODE_BUTTONS = [
  { tab: 'html', label: 'HTML', icon: Code2 },
  { tab: 'css', label: 'CSS', icon: Palette },
  { tab: 'javascript', label: 'JS', icon: Braces },
] as const;

/**
 * Content-specific settings for HTMLBlock (CodeBlock)
 * The code itself is written in the code panel
 */
function HTMLBlockContentSettings({
  props,
  setProp,
}: {
  props: HTMLBlockProps;
  setProp: (cb: (props: HTMLBlockProps) => void) => void;
}) {
  const canWriteCode = useCan('code.write');
  const openCode = useCodePanelStore((s) => s.open);
  const { id } = useNode((node) => ({ id: node.id }));

  return (
    <div className="space-y-4">
      {!canWriteCode && <CodeLockedNotice />}

      {/* The code is written in the panel at the bottom */}
      <div className="space-y-2">
        <Label className="text-xs">Code</Label>
        <div className="grid grid-cols-3 gap-1">
          {CODE_BUTTONS.map(({ tab, label, icon: Icon }) => (
            <Button key={tab} variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={() => openCode({ kind: 'block', nodeId: id }, tab)}>
              <Icon className="h-3 w-3" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          HTML and CSS show on the canvas as you type. JavaScript runs on the website, and here when you click Run.
        </p>
      </div>

      {/* Min Height */}
      <div className="space-y-2">
        <Label className="text-xs">Min Height ({props.minHeight || 60}px)</Label>
        <Slider
          value={[props.minHeight || 60]}
          onValueChange={([value]) => setProp((p: HTMLBlockProps) => (p.minHeight = value))}
          min={0}
          max={500}
          step={10}
        />
      </div>

      {/* Custom Classes */}
      <div className="space-y-2">
        <Label className="text-xs">Custom Classes</Label>
        <Input aria-label="Custom Classes"
          value={props.className || ''}
          onChange={(e) => setProp((p: HTMLBlockProps) => (p.className = e.target.value))}
          placeholder="Enter Tailwind classes..."
        />
      </div>
    </div>
  );
}

/**
 * Settings panel for CodeBlock (formerly HTMLBlock) component
 * All style tabs are available by default
 */
export function HTMLBlockSettings() {
  const {
    actions: { setProp },
    props,
  } = useNode((node) => ({
    props: node.data.props as HTMLBlockProps,
  }));

  return (
    <ElementSettingsSidebar
      contentSettings={
        <HTMLBlockContentSettings
          props={props}
          setProp={setProp}
        />
      }
    />
  );
}
