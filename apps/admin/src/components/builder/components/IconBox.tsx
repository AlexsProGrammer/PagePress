// PagePress v0.0.30 - 2026-12-30
// IconBox component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { iconPixels } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import { IconBoxSettings } from './IconBox.settings';
import { renderIcon } from '../inspector/inputs/IconPicker';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * IconBox component props
 */
export interface IconBoxProps {
  iconName?: string;
  iconSize?: string;
  iconColor?: string;
  heading?: string;
  headingTag?: 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  headingColor?: string;
  text?: string;
  textColor?: string;
  layout?: 'top' | 'left' | 'right';
  gap?: string;
  padding?: string;
  backgroundColor?: string;
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * IconBox component - Icon + heading + text combo
 */
export const IconBox: FC<IconBoxProps> & { craft?: Record<string, unknown> } = ({
  iconName = 'Star',
  iconSize = '48px',
  heading = 'Feature Title',
  headingTag = 'h3',
  text = 'Add a short description about this feature.',
}) => {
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('IconBox');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  const HeadingTag = headingTag;
  const size = iconPixels(iconSize, 48);
  const iconElement = renderIcon(iconName, { size, strokeWidth: 1.5 });

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      id={elementId}
      className={cn(transition, className)}
      style={editorOutline(editor)}
      {...attributes}
    >
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Icon Box
        </span>
      )}

      <div className="pp-iconbox-icon">
        {iconElement || (!isPreviewMode && (
          <div className="bg-muted rounded flex items-center justify-center" style={{ width: size, height: size }}>
            ?
          </div>
        ))}
      </div>

      <div className="pp-iconbox-content">
        <HeadingTag className="pp-iconbox-heading">{heading}</HeadingTag>
        <p className="pp-iconbox-text">{text}</p>
      </div>
    </div>
  );
};

/**
 * Craft.js configuration
 */
IconBox.craft = {
  displayName: 'Icon Box',
  props: {
    iconName: 'Star',
    iconSize: '48px',
    iconColor: '#3b82f6',
    heading: 'Feature Title',
    headingTag: 'h3',
    headingColor: '#000000',
    text: 'Add a short description about this feature.',
    textColor: '#6b7280',
    layout: 'top',
    gap: '16px',
    padding: '24px',
    backgroundColor: 'transparent',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: IconBoxSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
