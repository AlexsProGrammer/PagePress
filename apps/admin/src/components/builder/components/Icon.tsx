// PagePress v0.0.38 - 2026-12-30
// Icon component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { iconPixels } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import { IconSettings } from './Icon.settings';
import { hasLucideIcon, LucideByName } from '@/lib/lucide-by-name';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Icon component props
 */
export interface IconProps {
  iconName?: string;
  size?: string;
  color?: string;
  strokeWidth?: number;
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Icon component - Lucide icon with customization
 */
export const Icon: FC<IconProps> & { craft?: Record<string, unknown> } = ({
  iconName = 'Star',
  size = '24px',
  strokeWidth = 2,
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Icon');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  const iconElement = hasLucideIcon(iconName)
    ? <LucideByName name={iconName} size={iconPixels(size, 24)} strokeWidth={strokeWidth} />
    : null;

  return (
    <span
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
          Icon
        </span>
      )}
      {iconElement || (!isPreviewMode && <span className="text-muted-foreground text-sm">No icon</span>)}
    </span>
  );
};

/**
 * Craft.js configuration
 */
Icon.craft = {
  displayName: 'Icon',
  props: {
    iconName: 'Star',
    size: '24px',
    strokeWidth: 2,
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: IconSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
