// Let an element come in when the visitor scrolls to it

import { useNode } from '@craftjs/core';
import { ANIMATIONS, MAX_ANIMATION_DELAY, elementAnimation } from '@pagepress/types';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const LABELS: Record<(typeof ANIMATIONS)[number], string> = {
  'fade': 'Fade in', 'slide-up': 'Slide up', 'slide-left': 'Slide in from the right', 'slide-right': 'Slide in from the left', 'zoom': 'Zoom in',
};

export function AnimationSettings() {
  const { actions: { setProp }, stored } = useNode((node) => ({ stored: node.data.props.animation as unknown }));
  const animation = elementAnimation(stored);

  const change = (type: string, delay: number) => setProp((props: Record<string, unknown>) => {
    if (type) props.animation = { type, delay };
    else delete props.animation;
  });

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor="animation-type" className="text-xs">Animation when scrolled into view</Label>
        <select
          id="animation-type"
          className="h-8 w-full rounded-md border bg-background px-2 text-sm"
          value={animation?.type ?? ''}
          onChange={(e) => change(e.target.value, animation?.delay ?? 0)}
        >
          <option value="">None</option>
          {ANIMATIONS.map((type) => <option key={type} value={type}>{LABELS[type]}</option>)}
        </select>
      </div>
      {animation && (
        <div className="space-y-1">
          <Label htmlFor="animation-delay" className="text-xs">Delay in milliseconds</Label>
          <Input
            id="animation-delay" type="number" min={0} max={MAX_ANIMATION_DELAY} step={100} className="h-8 text-sm"
            value={animation.delay}
            onChange={(e) => change(animation.type, Number(e.target.value) || 0)}
          />
        </div>
      )}
      <p className="text-xs text-muted-foreground">Visitors who asked for less motion see the element at once. The canvas does not animate.</p>
    </div>
  );
}
