// PagePress v0.0.30 - 2026-12-30
// Div component for the page builder with advanced styling support

import React from 'react';
import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { EmptyHint } from '../blocks/EmptyHint';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC, ReactNode } from 'react';
import { DivSettings } from './Div.settings';
import type { HtmlTag } from '../inspector/inputs/TagSelector';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Div component props
 */
export interface DivProps {
  htmlTag?: HtmlTag;
  padding?: string;
  paddingTop?: string;
  paddingRight?: string;
  paddingBottom?: string;
  paddingLeft?: string;
  margin?: string;
  backgroundColor?: string;
  className?: string;
  children?: ReactNode;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Div component - Generic wrapper with advanced styling
 */
export const Div: FC<DivProps> & { craft?: Record<string, unknown> } = ({ htmlTag = 'div', children }) => {
  const { isPreviewMode } = useBuilderStore();

  const {
    connectors: { connect, drag },
    id,
  } = useNode((node) => ({
    id: node.id,
  }));

  const { isSelected, isHovered } = useEditor((state) => ({
    isSelected: state.events.selected.has(id),
    isHovered: state.events.hovered.has(id),
  }));

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Div');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  return React.createElement(
    htmlTag,
    {
      ref: (ref: HTMLElement | null) => {
        if (ref) connect(drag(ref));
      },
      id: elementId,
      className: cn(transition, className),
      style: editorOutline(editor, { idle: true }),
      ...attributes,
    },
    <>
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          {`<${htmlTag}>`}
        </span>
      )}
      {children}
      <EmptyHint />
    </>
  );
};

/**
 * Craft.js configuration
 */
Div.craft = {
  displayName: 'Div',
  props: {
    htmlTag: 'div',
    padding: '16px',
    margin: '0px',
    backgroundColor: 'transparent',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: DivSettings,
  },
  rules: {
    canDrag: () => true,
    canDrop: () => true,
    canMoveIn: () => true,
  },
};
