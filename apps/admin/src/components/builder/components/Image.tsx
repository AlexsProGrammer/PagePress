// PagePress v0.0.30 - 2026-12-30
// Image component for the page builder with advanced styling support

import { useNode, useEditor } from '@craftjs/core';
import { localUploadUrl } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import type { ImageProps } from '../types';
import { ImageSettings } from './Image.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';

// Extend ImageProps with advanced styling
interface ExtendedImageProps extends ImageProps {
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
}

/**
 * Image component - Image block with various display options
 */
export const BuilderImage: FC<ExtendedImageProps> & { craft?: Record<string, unknown> } = ({
  src = '',
  alt = 'Image',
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Image');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  if (!src) {
    // On the page: the alternative text, or nothing
    if (isPreviewMode) {
      return alt ? <div id={elementId} className={className || undefined} {...attributes}>{alt}</div> : null;
    }

    return (
      <div
        ref={(ref) => { if (ref) connect(drag(ref)); }}
        id={elementId}
        className={cn('relative border-2 border-dashed border-muted-foreground/25', transition, className)}
        style={{ minHeight: 200, ...editorOutline(editor) }}
        {...attributes}
      >
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Image
        </span>
      )}
        <div className="text-center text-muted-foreground">
          <span className="text-4xl">🖼️</span>
          <p className="text-sm mt-2">Click to add image</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pp-wrap">
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Image
        </span>
      )}
      <img
        ref={(ref) => { if (ref) connect(drag(ref)); }}
        id={elementId}
        src={localUploadUrl(src)}
        alt={alt}
        className={cn(transition, className)}
        style={editorOutline(editor)}
        {...attributes}
      />
    </div>
  );
};

/**
 * Craft.js configuration
 */
BuilderImage.craft = {
  displayName: 'Image',
  props: {
    src: '',
    alt: 'Image',
    width: 'full',
    height: 'auto',
    objectFit: 'cover',
    borderRadius: 0,
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: ImageSettings,
  },
  rules: {
    canDrag: () => true,
  },
};
