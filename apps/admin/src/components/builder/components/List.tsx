// PagePress v0.0.30 - 2026-12-30
// List component for the page builder with advanced styling support

import DOMPurify from 'dompurify';
import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import { useEffect } from 'react';
import type { FC } from 'react';
import { ListSettings } from './List.settings';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { ElementMetadata } from '../inspector/sidebar/types';
import { RichTextEditor } from '../editor';
import { Pencil, Check, X } from 'lucide-react';

/**
 * List component props
 */
export interface ListProps {
  listType?: 'ul' | 'ol';
  items?: string[];
  bulletStyle?: 'disc' | 'circle' | 'square' | 'decimal' | 'alpha' | 'roman' | 'none';
  color?: string;
  fontSize?: string;
  lineHeight?: string;
  gap?: string;
  padding?: string;
  className?: string;
  // Advanced styling
  advancedStyling?: Partial<AdvancedStyling>;
  metadata?: ElementMetadata;
  htmlContent?: string;
}

/**
 * List component - UL/OL with bullet/number style options
 */
export const List: FC<ListProps> & { craft?: Record<string, unknown> } = ({
  listType = 'ul',
  items = ['First item', 'Second item', 'Third item'],
  ...props
}) => {
  const { isPreviewMode, editingNodeId, setEditingNodeId } = useBuilderStore();

  const {
    connectors: { connect, drag },
    id,
    actions: { setProp },
  } = useNode((node) => ({
    id: node.id,
  }));

  const isEditing = editingNodeId === id;

  const { isSelected, isHovered } = useEditor((state) => ({
    isSelected: state.events.selected.has(id),
    isHovered: state.events.hovered.has(id),
  }));

  // Clear editing state when element is deselected
  useEffect(() => {
    if (!isSelected && isEditing) {
      setEditingNodeId(null);
    }
  }, [isSelected, isEditing, setEditingNodeId]);

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('List');

  // Handle content changes from rich text editor
  const handleContentChange = (newHtml: string) => {
    setProp((p: ListProps) => {
      p.htmlContent = newHtml;
    });
  };

  // Start editing
  const handleStartEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setEditingNodeId(id);
  };

  // Save and exit editing
  const handleSaveEditing = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    setEditingNodeId(null);
  };

  // Cancel editing
  const handleCancelEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setEditingNodeId(null);
  };

  // Display content - prefer htmlContent
  // If no htmlContent, construct it from items
  const displayContent = DOMPurify.sanitize(props.htmlContent ||
    `<${listType}>${items.map(i => `<li>${i}</li>`).join('')}</${listType}>`);

  // Editing mode
  if (isEditing) {
    return (
      <div
        ref={() => {
          // Do not connect in edit mode
        }}
        id={elementId}
        className={cn(
          'relative',
          !isPreviewMode && !hasCustomTransition && 'transition-all duration-150',
          className,
          'ring-2 ring-green-400 ring-offset-2'
        )}
        {...attributes}
      >
        {/* Selection label with save/cancel buttons */}
        <div className="absolute -top-6 left-0 flex items-center gap-1 z-10">
          <span className="text-xs text-white bg-green-600 px-1.5 py-0.5 rounded-t-lg font-medium">
            List (Editing)
          </span>
          <button
            onClick={handleSaveEditing}
            className="h-5 w-5 flex items-center justify-center bg-green-600 hover:bg-green-700 text-white rounded-t-lg transition-colors"
            title="Save and exit (Escape)"
          >
            <Check className="h-3 w-3" />
          </button>
          <button
            onClick={handleCancelEditing}
            className="h-5 w-5 flex items-center justify-center bg-red-500 hover:bg-red-600 text-white rounded-t-lg transition-colors"
            title="Cancel and exit"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <RichTextEditor
          content={displayContent}
          onChange={handleContentChange}
          onEscape={() => handleSaveEditing()}
          placeholder="List items..."
          className="min-h-[50px]"
        />
      </div>
    );
  }

  return (
    <div
      ref={(ref) => {
        if (ref) connect(drag(ref));
      }}
      id={elementId}
      className={cn(!isPreviewMode && !hasCustomTransition && 'transition-all duration-150', className)}
      style={editorOutline({ isPreviewMode, isSelected, isHovered })}
      {...attributes}
      onDoubleClick={handleStartEditing}
    >
      {/* Selection label with pen icon */}
      {isSelected && !isPreviewMode && (
        <div className="absolute -top-5 left-0 flex items-center gap-1 z-10">
          <span className="text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium">
            List
          </span>
          <button
            onClick={handleStartEditing}
            className="h-5 w-5 flex items-center justify-center bg-blue-600 hover:bg-blue-700 text-white rounded-t-lg transition-colors"
            title="Edit list"
          >
            <Pencil className="h-3 w-3" />
          </button>
        </div>
      )}

      <div
        dangerouslySetInnerHTML={{ __html: displayContent }}
      />
    </div>
  );
};

/**
 * Craft.js configuration
 */
List.craft = {
  displayName: 'List',
  props: {
    listType: 'ul',
    items: ['First item', 'Second item', 'Third item'],
    bulletStyle: 'disc',
    color: '#000000',
    fontSize: '16px',
    lineHeight: '1.6',
    gap: '8px',
    padding: '0px',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: ListSettings,
  },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false, // Leaf node - no children
  },
};
