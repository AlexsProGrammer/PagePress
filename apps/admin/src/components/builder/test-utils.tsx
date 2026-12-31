// A real Craft.js editor with the real blocks and the builder's actions, for tests

import { useEffect } from 'react';
import { expect, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Editor, Frame, useEditor, type SerializedNode, type SerializedNodes } from '@craftjs/core';
import type { Permission } from '@pagepress/types';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Page, User } from '@/api';
import type { Autosave } from '@/hooks/useAutosave';
import type { PageActions } from '@/hooks/usePageBuilder';
import { useAuthStore } from '@/stores/auth';
import { BuilderProvider, useBuilderContext } from './context';
import { componentResolver } from './resolver';
import { maskUnknownBlocks, serializeEditor } from './utils/missingBlocks';
import './utils/coalesceHistory';

export function node(
  name: string,
  parent: string | undefined,
  nodes: string[] = [],
  props: Record<string, unknown> = {},
): SerializedNode {
  return {
    type: { resolvedName: name },
    isCanvas: ['Container', 'Section', 'Div', 'Row', 'Column'].includes(name),
    props,
    displayName: name,
    custom: {},
    hidden: false,
    parent: parent as string,
    nodes,
    linkedNodes: {},
  };
}

export const probe = {} as {
  editor: ReturnType<typeof useEditor>;
  builder: ReturnType<typeof useBuilderContext>;
};

export const autosave = {
  connect: () => () => undefined,
  change: vi.fn(),
  flush: vi.fn(async () => true),
  isDirty: vi.fn(() => true),
  pause: vi.fn(),
  resume: vi.fn(),
  reset: vi.fn(),
} as unknown as Autosave;

function Probe() {
  const editor = useEditor();
  const builder = useBuilderContext();
  useEffect(() => {
    Object.assign(probe, { editor, builder });
  });
  return null;
}

export async function openBuilder(content: SerializedNodes, permissions: Permission[] = ['code.write', 'media.create', 'media.read', 'theme.update']) {
  cleanup();
  useAuthStore.setState({ user: { id: 'u1', permissions } as unknown as User, _initialCheckDone: true, isAuthenticated: true });
  const view = render(
    <TooltipProvider>
      <Editor resolver={componentResolver}>
        <BuilderProvider page={{ id: 'p1', version: 1, type: 'page' } as unknown as Page} pageActions={{} as PageActions} autosave={autosave}>
          <Probe />
          <Frame data={JSON.stringify(maskUnknownBlocks(content, componentResolver))} />
        </BuilderProvider>
      </Editor>
    </TooltipProvider>,
  );
  await waitFor(() => expect(probe.editor.query.getSerializedNodes().ROOT).toBeDefined());
  await act(async () => probe.editor.actions.history.clear());
  return view;
}

export const content = () => serializeEditor(probe.editor.query);
export const props = (id: string) => content()[id]!.props as Record<string, unknown>;
export const run = (action: () => void) => act(async () => { action(); });
export const select = (id: string | string[]) => run(() => probe.editor.actions.selectNode(id));
export const selected = () => [...probe.editor.query.getEvent('selected').all()];
export const kids = (id: string) => content()[id]!.nodes!;
export const typeOf = (id: string) => (content()[id]!.type as { resolvedName: string }).resolvedName;
