// Editing the text of a block on the canvas

import { useCallback, useEffect, useRef, type MouseEvent } from 'react';
import { useNode } from '@craftjs/core';
import type { Control, Props } from '@pagepress/blocks';
import { useBuilderStore } from '@/stores/builder';

type RichControl = Extract<Control, { type: 'richtext' }>;

/** The HTML and plain text of a change, in the props the control names */
export function setRichText(props: Props, key: string, control: RichControl, html: string): void {
  props[control.htmlProp] = html;
  if (control.syncsText) {
    const element = document.createElement('div');
    element.innerHTML = html;
    props[control.prop ?? key] = element.textContent || '';
  }
}

/** The HTML an editor starts with */
export function editorHtml(props: Props, key: string, control: RichControl): string {
  return control.initialHtml?.(props) ?? String(props[control.htmlProp] || props[control.prop ?? key] || '');
}

export function useInlineEditing(key: string | undefined, control: RichControl | undefined, props: Props, isSelected: boolean) {
  const { id, actions: { setProp } } = useNode((node) => ({ id: node.id }));
  const editingNodeId = useBuilderStore((s) => s.editingNodeId);
  const setEditingNodeId = useBuilderStore((s) => s.setEditingNodeId);
  const isEditing = !!control && editingNodeId === id;

  /** The text as it was when editing started, for Cancel */
  const before = useRef<Props | null>(null);
  useEffect(() => {
    if (!isEditing || !control || !key) before.current = null;
    else before.current ??= { [control.htmlProp]: props[control.htmlProp], [control.prop ?? key]: props[control.prop ?? key] };
  }, [isEditing, control, key, props]);

  useEffect(() => {
    if (!isSelected && isEditing) setEditingNodeId(null);
  }, [isSelected, isEditing, setEditingNodeId]);

  const stop = (e?: MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
  };

  const start = useCallback((e: MouseEvent) => {
    stop(e);
    setEditingNodeId(id);
  }, [id, setEditingNodeId]);

  const save = useCallback((e?: MouseEvent) => {
    stop(e);
    setEditingNodeId(null);
  }, [setEditingNodeId]);

  const cancel = (e: MouseEvent) => {
    stop(e);
    const old = before.current;
    if (old && Object.entries(old).some(([name, value]) => props[name] !== value)) {
      setProp((p: Props) => Object.assign(p, old));
    }
    setEditingNodeId(null);
  };

  const change = useCallback((html: string) => {
    if (control && key) setProp((p: Props) => setRichText(p, key, control, html));
  }, [control, key, setProp]);

  return { isEditing, start, save, cancel, change };
}
