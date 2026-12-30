// PagePress v0.0.30 - 2026-12-30
// Button component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import { renderIcon } from '../inspector/inputs/IconPicker';
import type { FC } from 'react';
import type { ButtonProps } from '../types';
import { ButtonSettings } from './Button.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

// Extend ButtonProps with advanced styling
interface ExtendedButtonProps extends ButtonProps {
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Button component - Interactive button block
 */
export const BuilderButton: FC<ExtendedButtonProps> & { craft?: Record<string, unknown> } = ({
  text = 'Click me',
  href = '',
  target = '_self',
  fullWidth = false,
  iconBefore,
  iconAfter,
  iconSize = 16,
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Button');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  const ButtonElement = href ? 'a' : 'button';
  const linkProps = href
    ? { href, target, rel: target === '_blank' ? 'noopener noreferrer' : undefined }
    : { type: 'button' as const };

  return (
    <span className={cn('pp-wrap', fullWidth && 'pp-wrap-full')}>
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Button
        </span>
      )}
      <ButtonElement
        ref={(ref: HTMLButtonElement | HTMLAnchorElement | null) => {
          if (ref) connect(drag(ref));
        }}
        id={elementId}
        className={cn(transition, className)}
        style={editorOutline(editor, { offset: 2 })}
        onClick={(e: React.MouseEvent) => {
          if (!isPreviewMode) e.preventDefault();
        }}
        {...linkProps}
        {...attributes}
      >
        {iconBefore ? renderIcon(iconBefore, { size: iconSize }) : null}
        {text}
        {iconAfter ? renderIcon(iconAfter, { size: iconSize }) : null}
      </ButtonElement>
    </span>
  );
};

/**
 * Craft.js configuration
 */
BuilderButton.craft = {
  displayName: 'Button',
  props: {
    text: 'Click me',
    variant: 'primary',
    size: 'md',
    href: '',
    target: '_self',
    borderRadius: 6,
    fullWidth: false,
    className: '',
    iconBefore: '',
    iconAfter: '',
    iconSize: 16,
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: ButtonSettings,
  },
  rules: {
    canDrag: () => true,
  },
};
