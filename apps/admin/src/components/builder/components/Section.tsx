// PagePress v0.0.30 - 2026-12-30
// Section component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { EmptyHint } from '../blocks/EmptyHint';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC, ReactNode } from 'react';
import { SectionSettings } from './Section.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Section component props
 */
export interface SectionProps {
  contentWidth?: 'full' | 'boxed';
  maxWidth?: string;
  minHeight?: string;
  verticalAlign?: 'start' | 'center' | 'end';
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
 * Section component - Full-width wrapper with semantic <section> tag
 */
export const Section: FC<SectionProps> & { craft?: Record<string, unknown> } = ({ children }) => {
  const { isPreviewMode } = useBuilderStore();

  const {
    connectors: { connect },
    id,
  } = useNode((node) => ({
    id: node.id,
  }));

  const { isSelected, isHovered } = useEditor((state) => ({
    isSelected: state.events.selected.has(id),
    isHovered: state.events.hovered.has(id),
  }));

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Section');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  return (
    <section
      ref={(ref) => {
        if (ref) connect(ref);
      }}
      id={elementId}
      className={cn(transition, className)}
      style={editorOutline(editor, { idle: true })}
      {...attributes}
    >
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Section
        </span>
      )}
      {/* Inner box for the content width */}
      <div className="pp-section-inner">{children}<EmptyHint /></div>
    </section>
  );
};

/**
 * Craft.js configuration
 */
Section.craft = {
  displayName: 'Section',
  props: {
    contentWidth: 'boxed',
    maxWidth: '',
    minHeight: '300px',
    verticalAlign: 'start',
    padding: '40px',
    backgroundColor: 'transparent',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: SectionSettings,
  },
  rules: {
    canDrag: () => true,
    canDrop: () => true,
    canMoveIn: () => true,
  },
};
