// PagePress v0.0.30 - 2026-12-30
// Divider component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import { DividerSettings } from './Divider.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Divider component props
 */
export interface DividerProps {
  style?: 'solid' | 'dashed' | 'dotted' | 'double';
  width?: string;
  thickness?: string;
  color?: string;
  margin?: string;
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Divider component - Horizontal line with style options
 */
export const Divider: FC<DividerProps> & { craft?: Record<string, unknown> } = () => {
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Divider');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      id={elementId}
      className={cn(transition, className)}
      style={editorOutline(editor, { offset: 2 })}
      {...attributes}
    >
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Divider
        </span>
      )}
      <hr />
    </div>
  );
};

/**
 * Craft.js configuration
 */
Divider.craft = {
  displayName: 'Divider',
  props: {
    style: 'solid',
    width: '100%',
    thickness: '1px',
    color: '#e5e7eb',
    margin: '16px',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: DividerSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
