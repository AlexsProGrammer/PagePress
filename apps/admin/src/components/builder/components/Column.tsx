// PagePress v0.0.30 - 2026-12-30
// Column component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { EmptyHint } from '../blocks/EmptyHint';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC, ReactNode } from 'react';
import { ColumnSettings } from './Column.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Column component props
 */
export interface ColumnProps {
  width?: string;
  minWidth?: string;
  maxWidth?: string;
  order?: number;
  alignSelf?: 'auto' | 'start' | 'center' | 'end' | 'stretch';
  padding?: string;
  paddingTop?: string;
  paddingRight?: string;
  paddingBottom?: string;
  paddingLeft?: string;
  backgroundColor?: string;
  className?: string;
  children?: ReactNode;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Column component - Flex item with responsive width controls
 */
export const Column: FC<ColumnProps> & { craft?: Record<string, unknown> } = ({ children }) => {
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Column');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      id={elementId}
      className={cn(transition, className)}
      style={editorOutline(editor, { idle: true })}
      {...attributes}
    >
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Column
        </span>
      )}
      {children}
      <EmptyHint />
    </div>
  );
};

/**
 * Craft.js configuration
 */
Column.craft = {
  displayName: 'Column',
  props: {
    width: 'auto',
    minWidth: '0px',
    maxWidth: 'none',
    order: 0,
    alignSelf: 'auto',
    padding: '16px',
    backgroundColor: 'transparent',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: ColumnSettings,
  },
  rules: {
    canDrag: () => true,
    canDrop: () => true,
    canMoveIn: () => true,
  },
};
