// PagePress v0.0.34 - 2026-12-30
// useAdvancedStyling - the CSS, ID, classes and attributes of a builder block

import type { CSSProperties } from 'react';
import { useLayoutEffect } from 'react';
import { useNode } from '@craftjs/core';
import {
  elementAttributes,
  elementClasses,
  elementDomId,
  mergeElementMetadata,
  resolveClassRefs,
} from '@pagepress/types';
import { elementCss } from '@pagepress/blocks';
import { useBuilderStore } from '@/stores/builder';
import { useStyleClassStore } from '@/stores/styleClasses';
import { useBreakpointWidths } from '../global/useTheme';

/**
 * Writes the block's CSS into the document and returns what its element needs.
 * The CSS comes from the same code as on the public site
 *
 * @param type The block's name in stored content, such as "Button"
 */
export function useAdvancedStyling(type: string) {
  const { props, nodeId } = useNode((node) => ({ props: node.data.props, nodeId: node.id }));
  const isPreviewMode = useBuilderStore((state) => state.isPreviewMode);
  const breakpoints = useBreakpointWidths();
  const classes = useStyleClassStore((state) => state.classes);

  const merged = mergeElementMetadata(props);
  // The applied classes are IDs in the content; the class attribute takes their names
  const named = resolveClassRefs(merged, classes).props;
  const elementId = elementDomId(nodeId, merged);
  const css = elementCss(`#${elementId}`, type, merged, {
    breakpoints,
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
    className: elementClasses(named),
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
