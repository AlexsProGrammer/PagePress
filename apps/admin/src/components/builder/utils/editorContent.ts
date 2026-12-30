// PagePress v0.0.26 - 2026-12-30
// Replacing what the editor shows, without leaving the builder

import type { SerializedNodes, useEditor } from '@craftjs/core';
import { useBuilderStore } from '@/stores/builder';
import { componentResolver } from '../resolver';
import { maskUnknownBlocks, serializeEditor } from './missingBlocks';

type Editor = ReturnType<typeof useEditor>;

/** A page nobody has built yet, like the one the Canvas starts with */
const EMPTY_PAGE: SerializedNodes = {
  ROOT: {
    type: { resolvedName: 'Container' },
    isCanvas: true,
    props: { display: 'flex', flexDirection: 'column', padding: 24, minHeight: 400, backgroundColor: '#ffffff' },
    displayName: 'Container',
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: null,
  },
};

/** Take what the editor shows now as saved. Call once the content has been rendered */
export function markContentSaved(query: { serialize: () => string }): void {
  useBuilderStore.getState().setSavedContent(JSON.stringify(serializeEditor(query)));
  useBuilderStore.getState().setHasUnsavedChanges(false);
}

export function replaceContent(
  content: Record<string, unknown>,
  actions: Editor['actions'],
  query: Editor['query'],
): void {
  const nodes = 'ROOT' in content ? (content as unknown as SerializedNodes) : EMPTY_PAGE;
  useBuilderStore.getState().setSavedContent(null);
  // Selected elements may not exist any more
  actions.clearEvents();
  actions.deserialize(JSON.stringify(maskUnknownBlocks(nodes, componentResolver)));
  actions.history.clear();
  setTimeout(() => markContentSaved(query), 0);
}
