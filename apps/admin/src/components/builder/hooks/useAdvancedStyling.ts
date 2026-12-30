// PagePress v0.0.30 - 2026-12-30
// useAdvancedStyling - the CSS, ID, classes and attributes of a builder block

import type { CSSProperties } from 'react';
import { useLayoutEffect, useMemo } from 'react';
import { useNode } from '@craftjs/core';
import {
  DEFAULT_BLOCK_THEME,
  elementAttributes,
  elementClasses,
  elementCss,
  elementDomId,
  mergeElementMetadata,
  type BlockTheme,
} from '@pagepress/types';
import { useBuilderStore } from '@/stores/builder';
import { useGlobalSettingsStore } from '../global/globalSettingsStore';

/** The theme fonts the builder shows. The public site gets them with Plan 12 */
function useBlockTheme(): BlockTheme {
  const typography = useGlobalSettingsStore((state) => state.themeSettings?.typography);
  return useMemo(() => ({
    headingFont: typography?.fontFamily?.heading || DEFAULT_BLOCK_THEME.headingFont,
    bodyFont: typography?.fontFamily?.body || DEFAULT_BLOCK_THEME.bodyFont,
    headingLineHeight: typography?.headingLineHeight || DEFAULT_BLOCK_THEME.headingLineHeight,
    bodyLineHeight: typography?.bodyLineHeight || DEFAULT_BLOCK_THEME.bodyLineHeight,
    baseFontSize: typography?.baseFontSize || DEFAULT_BLOCK_THEME.baseFontSize,
  }), [typography]);
}

/**
 * Writes the block's CSS into the document and returns what its element needs.
 * The CSS comes from the same code as on the public site
 *
 * @param type The block's name in stored content, such as "Button"
 */
export function useAdvancedStyling(type: string) {
  const { props, nodeId } = useNode((node) => ({ props: node.data.props, nodeId: node.id }));
  const isPreviewMode = useBuilderStore((state) => state.isPreviewMode);
  const theme = useBlockTheme();

  const merged = mergeElementMetadata(props);
  const elementId = elementDomId(nodeId, merged);
  const css = elementCss(`#${elementId}`, type, merged, {
    theme,
    isRoot: nodeId === 'ROOT' && isPreviewMode,
    simulate: true,
  });

  useLayoutEffect(() => {
    if (!css) return;
    const tag = document.createElement('style');
    tag.setAttribute('data-pp-element', elementId);
    tag.textContent = css;
    document.head.appendChild(tag);
    return () => tag.remove();
  }, [css, elementId]);

  return {
    elementId,
    className: elementClasses(merged),
    attributes: elementAttributes(merged),
    /** Custom transitions must not be replaced by the editor's own */
    hasCustomTransition: Boolean((props.advancedStyling as { transition?: { enabled?: boolean } } | undefined)?.transition?.enabled),
  };
}

/** The editor's marking of a block. Never set in preview mode */
export function editorOutline(
  { isPreviewMode, isSelected, isHovered }: { isPreviewMode: boolean; isSelected: boolean; isHovered: boolean },
  { offset = -2, idle = false }: { offset?: number; idle?: boolean } = {},
): CSSProperties {
  if (isPreviewMode) return {};
  if (isSelected) return { outline: '2px solid #2563eb', outlineOffset: `${offset}px` };
  if (isHovered) return { outline: '2px dashed #60a5fa', outlineOffset: `${offset}px` };
  return idle ? { outline: '1px dashed #d1d5db', outlineOffset: '-1px' } : {};
}

export default useAdvancedStyling;
