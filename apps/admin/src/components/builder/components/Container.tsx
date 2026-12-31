// PagePress v0.0.30 - 2026-12-30
// Container component for the page builder with advanced styling support

import React from 'react';
import { useNode, useEditor } from '@craftjs/core';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { EmptyHint } from '../blocks/EmptyHint';
import { useAdvancedStyling, editorOutline } from '../hooks/useAdvancedStyling';
import type { FC } from 'react';
import type { ContainerProps } from '../types';
import { ContainerSettings } from './Container.settings';

/**
 * Container component - A flexible wrapper component with advanced styling
 */
export const Container: FC<ContainerProps> & { craft?: Record<string, unknown> } = ({
  htmlTag = 'div',
  children,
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

  const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling('Container');
  const editor = { isPreviewMode, isSelected, isHovered };
  const transition = !isPreviewMode && !hasCustomTransition && 'transition-all duration-150';

  const { isCanvas } = useNode((node) => ({ isCanvas: node.data.isCanvas }));

  return React.createElement(
    htmlTag,
    {
      ref: (ref: HTMLElement | null) => {
        if (ref) {
          if (isCanvas) connect(ref);
          else connect(drag(ref));
        }
      },
      id: elementId,
      className: cn(transition, className),
      style: editorOutline(editor, { idle: true }),
      ...attributes,
    },
    <>
      {isSelected && !isPreviewMode && (
        <span className="absolute -top-5 left-0 text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium z-10">
          Container
        </span>
      )}
      {children}
      <EmptyHint />
    </>
  );
};

/**
 * Craft.js configuration
 */
Container.craft = {
  displayName: 'Container',
  props: {
    htmlTag: 'div',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'start',
    alignItems: 'stretch',
    gap: 8,
    margin: 0,
    backgroundColor: 'transparent',
    borderRadius: 0,
    borderWidth: 0,
    borderColor: '#e5e7eb',
    minHeight: 60,
    width: 'full',
    className: '',
    // Advanced styling props
    advancedStyling: {},
    pseudoStateStyling: {},
    metadata: undefined,
  },
  related: {
    settings: ContainerSettings,
  },
  rules: {
    canDrag: () => true,
    canDrop: () => true,
    canMoveIn: () => true,
  },
};
