// PagePress v0.0.34 - 2026-12-30
// Wraps every block of the canvas: bound values, the preview's conditions, the "Visible on" setting and the eye icon of a block with rules

import type { ComponentType } from 'react';
import { Eye } from 'lucide-react';
import type { DynamicBindings, VisibilityRules } from '@pagepress/types';
import { useBuilderStore } from '@/stores/builder';
import { useBreakpointStore } from '../responsive/breakpointStore';
import { useBoundProps } from './useDynamicValue';
import { useVisibilityConditions } from './useVisibilityConditions';
import { canvasDevice } from './canvas';
import { t } from '@/i18n';

interface CanvasDynamicProps {
  dynamicBindings?: DynamicBindings;
  visibilityRules?: VisibilityRules;
  metadata?: { hiddenOn?: unknown };
}

/**
 * The block as the canvas shows it. Bindings show the real values, and in the preview a block
 * whose rules hide it is left out. Outside the preview a block with rules gets an eye icon
 */
export function withCanvasDynamics<P extends object>(Block: ComponentType<P>): ComponentType<P> {
  function CanvasBlock(props: P) {
    const withRules = props as P & CanvasDynamicProps;
    const isPreview = useBuilderStore((s) => s.isPreviewMode);
    const hideHidden = useBuilderStore((s) => s.hideHiddenBlocks);
    const breakpoint = useBreakpointStore((s) => s.currentBreakpoint);
    const bound = useBoundProps(props, withRules.dynamicBindings);
    const visible = useVisibilityConditions(withRules.visibilityRules, isPreview);

    // "Visible on": a block switched off for this screen size is faded while editing
    const hiddenHere = (withRules.metadata?.hiddenOn as unknown[] | undefined)?.includes(canvasDevice(breakpoint)) === true;

    if (!visible) return null;
    if (hiddenHere && (isPreview || hideHidden)) return null;

    const hasRules = withRules.visibilityRules?.enabled === true;
    return (
      <>
        {hasRules && !isPreview && (
          <span
            className="pointer-events-none absolute right-1 top-1 z-10 flex items-center gap-1 rounded bg-amber-500 px-1 py-0.5 text-[10px] font-medium text-white"
            title={t('This block has visibility conditions. Open Preview and choose a viewer to see the result')}
            aria-label={t('Has visibility conditions')}
          >
            <Eye className="size-3" aria-hidden="true" />
          </span>
        )}
        {hiddenHere && !isPreview ? (
          <div style={{ opacity: 0.4 }} title={t('Hidden on this screen size')} data-pp-hidden-here="true">
            <Block {...bound} />
          </div>
        ) : (
          <Block {...bound} />
        )}
      </>
    );
  }
  CanvasBlock.displayName = `Canvas(${Block.displayName ?? Block.name ?? 'Block'})`;

  // Craft.js reads the defaults and the settings of a block from `craft`
  Object.defineProperty(CanvasBlock, 'craft', { get: () => (Block as { craft?: unknown }).craft });
  return CanvasBlock;
}
