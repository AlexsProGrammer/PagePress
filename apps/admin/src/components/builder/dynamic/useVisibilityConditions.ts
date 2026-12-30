// PagePress v0.0.33 - 2026-12-30
// useVisibilityConditions — the builder's preview applies the same rules as the public page

import { useMemo } from 'react';
import { isVisible, type VisibilityRules } from '@pagepress/types';
import { useAuthStore } from '@/stores/auth';
import { useBreakpointStore } from '../responsive/breakpointStore';
import { useBuilderStore } from '@/stores/builder';
import { useDynamicDataStore } from './dynamicDataStore';
import { canvasDevice, previewContext } from './canvas';

/**
 * Whether the block is shown on the canvas.
 *
 * Outside the preview the block is always shown, so that it can be edited. In the preview the
 * rules decide, for the viewer chosen in the preview ("View as") and the device of the canvas.
 *
 * @param rules - The visibility rules of the block
 * @param isPreview - Whether the builder shows the preview
 */
export function useVisibilityConditions(rules: VisibilityRules | undefined, isPreview: boolean = false): boolean {
  const account = useAuthStore((s) => s.user);
  const previewViewer = useBuilderStore((s) => s.previewViewer);
  const breakpoint = useBreakpointStore((s) => s.currentBreakpoint);
  const isHomepage = useDynamicDataStore((s) => s.page?.isHomepage ?? false);

  return useMemo(() => {
    if (!isPreview || !rules?.enabled) return true;

    const ctx = previewContext(previewViewer, account, isHomepage);
    return isVisible(rules, ctx, canvasDevice(breakpoint));
  }, [rules, isPreview, previewViewer, account, isHomepage, breakpoint]);
}
