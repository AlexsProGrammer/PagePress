// PagePress v0.0.30 - 2026-12-30
// Link component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import { LinkSettings } from './Link.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

/**
 * Link component props
 */
export interface LinkProps {
  text?: string;
  href?: string;
  target?: '_self' | '_blank';
  color?: string;
  hoverColor?: string;
  underline?: 'always' | 'hover' | 'none';
  fontSize?: string;
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Link component - Styled anchor with hover states
 */
export const Link: FC<LinkProps> & { craft?: Record<string, unknown> } = ({
  text = 'Click here',
  href = '#',
  target = '_self',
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Link');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  return (
    <span className="pp-wrap">
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Link
        </span>
      )}
      <a
        ref={(ref) => {
          if (ref) connect(drag(ref));
        }}
        id={elementId}
        href={href}
        target={target}
        rel={target === '_blank' ? 'noopener noreferrer' : undefined}
        onClick={(e) => {
          if (!isPreviewMode) e.preventDefault();
        }}
        className={cn(transition, className)}
        style={editorOutline(editor, { offset: 2 })}
        {...attributes}
      >
        {text}
      </a>
    </span>
  );
};

/**
 * Craft.js configuration
 */
Link.craft = {
  displayName: 'Link',
  props: {
    text: 'Click here',
    href: '#',
    target: '_self',
    color: '#3b82f6',
    hoverColor: '#2563eb',
    underline: 'hover',
    fontSize: '16px',
    fontWeight: 'normal',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: LinkSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
