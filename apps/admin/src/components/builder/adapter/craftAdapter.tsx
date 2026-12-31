// The only place that knows both a block definition and Craft.js: it wraps the block's View with
// selecting, dragging and editing on the canvas

import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { useEditor, useNode, type Node, type UserComponent } from '@craftjs/core';
import { Check, Pencil, X } from 'lucide-react';
import { ErrorBoundary } from 'react-error-boundary';
import { getBlock, reactAttributes, type BlockDefinition, type Control, type Props, type RenderEnv } from '@pagepress/blocks';
import { cn } from '@/lib/utils';
import { useBuilderStore } from '@/stores/builder';
import { EmptyHint } from '../blocks/EmptyHint';
import { BlockSettings } from '../controls/BlockSettings';
import { RichTextEditor } from '../editor';
import { editorOutline, useAdvancedStyling } from '../hooks/useAdvancedStyling';
import { clientIcon, sanitizeHtml } from './clientEnv';
import { EDITOR_EXTRAS } from './editorExtras';
import { editorHtml, useInlineEditing } from './useInlineEditing';
import { t } from '@/i18n';

const LABEL = 'text-xs text-white bg-blue-600 px-1.5 py-0.5 rounded-t-lg font-medium';
const ICON_BUTTON = 'h-5 w-5 flex items-center justify-center text-white rounded-t-lg transition-colors';

export function craftAdapter(block: BlockDefinition): UserComponent<Props> {
  const extras = EDITOR_EXTRAS[block.name] ?? {};
  const inline = Object.entries(block.controls)
    .find((entry): entry is [string, Extract<Control, { type: 'richtext' }>] => entry[1].type === 'richtext' && !!entry[1].inline);
  const [inlineKey, inlineControl] = inline ?? [];
  const isContainer = block.accepts !== false;
  const useData = extras.useData ?? (() => undefined);

  const BlockNode = ({ children, ...props }: Props & { children?: ReactNode }) => {
    const isPreview = useBuilderStore((s) => s.isPreviewMode);
    const { connectors: { connect, drag }, id, isCanvas } = useNode((node) => ({ id: node.id, isCanvas: node.data.isCanvas }));
    const { isSelected, isHovered } = useEditor((state) => ({
      isSelected: state.events.selected.has(id),
      isHovered: state.events.hovered.has(id),
    }));
    const { elementId, className, attributes, hasCustomTransition } = useAdvancedStyling(block.name);
    const editing = useInlineEditing(inlineKey, inlineControl, props, isSelected);
    const state = { isSelected, isHovered };
    // The same hook on every render: it belongs to the block, not to its props
    const data = useData(props);

    const env: RenderEnv = { mode: isPreview ? 'preview' : 'builder', icon: clientIcon, sanitize: sanitizeHtml };
    const empty = !isPreview;
    const style: CSSProperties | undefined = isPreview || editing.isEditing
      ? undefined
      : {
          ...editorOutline({ isPreviewMode: false, ...state }, { offset: extras.outlineOffset ?? -2, idle: isContainer }),
          ...extras.style?.(props, state),
        };

    const attrs: Record<string, unknown> = {
      id: elementId,
      className: cn(
        !isPreview && !editing.isEditing && !hasCustomTransition && 'transition-all duration-150',
        !isPreview && extras.className?.(props, empty),
        className,
        editing.isEditing && cn(extras.editingClass, 'ring-2 ring-green-400 ring-offset-2'),
      ) || undefined,
      ...(style && { style }),
      ...reactAttributes(attributes),
      // Not connected while the text is edited, so that it can be selected with the mouse
      ref: editing.isEditing ? undefined : (element: HTMLElement | null) => {
        if (!element) return;
        if (extras.noDrag || (isContainer && isCanvas && block.name === 'Container')) connect(element);
        else connect(drag(element));
      },
      // A link must not leave the builder
      onClickCapture: (event: MouseEvent) => {
        if (!isPreview && (event.target as Element).closest?.('a')) event.preventDefault();
      },
      ...(inlineControl && !isPreview && !editing.isEditing && { onDoubleClick: editing.start }),
    };

    const label = t(extras.label?.(props) ?? block.label);
    const title = block.label.toLowerCase();
    let overlay: ReactNode;
    if (editing.isEditing) {
      overlay = (
        <div className="absolute -top-6 left-0 flex items-center gap-1 z-10">
          <span className="text-xs text-white bg-green-600 px-1.5 py-0.5 rounded-t-lg font-medium">{t('{{label}} (Editing)', { label })}</span>
          <button type="button" onClick={editing.save} className={cn(ICON_BUTTON, 'bg-green-600 hover:bg-green-700')} title={t('Keep changes')}>
            <Check className="h-3 w-3" />
          </button>
          <button type="button" onClick={editing.cancel} className={cn(ICON_BUTTON, 'bg-red-500 hover:bg-red-600')} title={t('Undo changes')}>
            <X className="h-3 w-3" />
          </button>
        </div>
      );
    } else if (!isPreview) {
      const own = extras.overlay?.(props);
      const selection = isSelected && (inlineControl ? (
        <div className="absolute -top-5 left-0 flex items-center gap-1 z-10">
          <span className={LABEL}>{label}</span>
          <button type="button" onClick={editing.start} className={cn(ICON_BUTTON, 'bg-blue-600 hover:bg-blue-700')} title={t('Edit {{title}}', { title: title })}>
            <Pencil className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <span className={cn('absolute -top-5 left-0 z-10 whitespace-nowrap', LABEL)}>{label}</span>
      ));
      if (own || selection) overlay = <>{own}{selection}</>;
    }

    const content = editing.isEditing && inlineControl && inlineKey ? (
      <RichTextEditor
        content={sanitizeHtml(editorHtml(props, inlineKey, inlineControl), 'rich')}
        onChange={editing.change}
        onEscape={() => editing.save()}
        placeholder={typeof inlineControl.placeholder === 'string' ? inlineControl.placeholder : undefined}
        minimalMode={inlineControl.minimal}
      />
    ) : undefined;

    const { View } = block;
    const inner = isContainer ? <>{children}<EmptyHint /></> : children;
    const Wrap = extras.wrap;
    // A block that fails says so in its place; the rest of the canvas stays usable
    const failed = () => <div {...attrs} data-pp-block-error="true">{t('The block "{{label}}" could not be shown.', { label: t(block.label) })}</div>;
    return (
      <ErrorBoundary fallbackRender={failed} resetKeys={[props, isPreview]}>
        <View
          props={props}
          attrs={attrs}
          env={env}
          data={data}
          overlay={overlay}
          content={content}
          placeholder={isPreview ? undefined : extras.placeholder?.(props)}
          extra={isPreview ? undefined : extras.extra?.(state)}
        >
          {Wrap ? <Wrap nodeId={id}>{inner}</Wrap> : inner}
        </View>
      </ErrorBoundary>
    );
  };
  BlockNode.displayName = block.name;

  const Settings = () => <BlockSettings block={block} />;
  Settings.displayName = `Settings(${block.name})`;

  const accepts = block.accepts;
  BlockNode.craft = {
    displayName: block.label,
    props: block.defaults,
    related: { settings: Settings },
    rules: {
      canDrag: () => true,
      ...(accepts === true && { canDrop: () => true, canMoveIn: () => true }),
      ...(accepts === false && { canMoveIn: () => false }),
      ...(Array.isArray(accepts) && {
        canDrop: () => true,
        canMoveIn: (incoming: Node[]) => incoming.every((node) => accepts.some((name: string) => getBlock(name)?.label === node.data.displayName)),
      }),
    },
  };

  return BlockNode as UserComponent<Props>;
}
