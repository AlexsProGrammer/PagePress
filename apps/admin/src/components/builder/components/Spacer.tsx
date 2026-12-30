// PagePress v0.0.30 - 2026-12-30
// Spacer component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import { SpacerSettings } from './Spacer.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Spacer component props
 */
export interface SpacerProps {
  height?: string;
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Spacer component - Invisible height block
 */
export const Spacer: FC<SpacerProps> & { craft?: Record<string, unknown> } = ({ height = '40px' }) => {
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Spacer');
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  // The spacer is invisible on the page, so the editor marks where it is
  const marking: React.CSSProperties = isPreviewMode
    ? {}
    : {
        border: isSelected ? '2px solid #2563eb' : isHovered ? '2px dashed #60a5fa' : '1px dashed #d1d5db',
        backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.1)' : 'rgba(156, 163, 175, 0.1)',
      };

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      id={elementId}
      className={cn(!isPreviewMode && 'relative items-center justify-center', transition, className)}
      style={marking}
      aria-hidden="true"
      {...attributes}
    >
      {!isPreviewMode && (
        <span className="text-xs text-muted-foreground select-none">
          Spacer: {height}
        </span>
      )}
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Spacer
        </span>
      )}
    </div>
  );
};

/**
 * Craft.js configuration
 */
Spacer.craft = {
  displayName: 'Spacer',
  props: {
    height: '40px',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: SpacerSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
