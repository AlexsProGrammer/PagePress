// Opening a page must not change it, and Cancel must bring the old text back

import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { Editor, Frame, useEditor, type SerializedNode, type SerializedNodes } from '@craftjs/core';
import { componentResolver } from '../resolver';
import { useBuilderStore } from '@/stores/builder';

function node(name: string, parent: string | undefined, nodes: string[], props: Record<string, unknown>): SerializedNode {
  return {
    type: { resolvedName: name },
    isCanvas: name === 'Container',
    props,
    displayName: name,
    custom: {},
    hidden: false,
    parent: parent as string,
    nodes,
    linkedNodes: {},
  };
}

/** Blocks without any size, as the API or an import creates them */
const page: SerializedNodes = {
  ROOT: node('Container', undefined, ['head', 'text', 'button', 'list'], {}),
  head: node('Heading', 'ROOT', [], { text: 'Title', htmlContent: 'Title', level: 1, advancedStyling: {} }),
  text: node('Text', 'ROOT', [], { text: 'Body', htmlContent: '<p>Body</p>', advancedStyling: {} }),
  button: node('Button', 'ROOT', [], { text: 'Go' }),
  list: node('List', 'ROOT', [], { htmlContent: '<ul><li>One</li></ul>' }),
};

// jsdom has no layout; the editor asks for it when it scrolls to the cursor
const noRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
Range.prototype.getClientRects ??= noRects;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
(Text.prototype as { getClientRects?: () => DOMRectList }).getClientRects ??= noRects;

const probe = {} as { editor: ReturnType<typeof useEditor> };

function Probe() {
  const editor = useEditor();
  useEffect(() => {
    probe.editor = editor;
  });
  return null;
}

async function open() {
  const onNodesChange = vi.fn();
  const view = render(
    <Editor resolver={componentResolver} onNodesChange={onNodesChange}>
      <Probe />
      <Frame data={JSON.stringify(page)} />
    </Editor>,
  );
  await waitFor(() => expect(view.container.querySelector('h1')).not.toBeNull());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return { view, onNodesChange };
}

const props = (id: string) => probe.editor.query.getSerializedNodes()[id]!.props;

afterEach(() => {
  cleanup();
  useBuilderStore.getState().reset();
});

describe('text blocks', () => {
  it('store nothing when a page is opened, and still show the default sizes', async () => {
    const { view, onNodesChange } = await open();

    for (const id of ['head', 'text', 'button', 'list']) {
      expect(props(id).advancedStyling?.typography).toBeUndefined();
    }
    expect(props('head').fontSizeModified).toBe(false);
    // The size is the theme's, so a change of the theme reaches the heading
    const style = document.querySelector(`style[data-pp-element="${view.container.querySelector('h1')!.id}"]`);
    expect(style?.textContent).toContain('font-size: var(--pp-font-size-h1)');
    // Craft.js may report the initial load once
    expect(onNodesChange.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it.each([
    ['head', 'Edit heading', 'Title'],
    ['text', 'Edit text', '<p>Body</p>'],
  ])('puts the text of the %s back on Cancel, and keeps it on Escape', async (id, editTitle, original) => {
    const { view } = await open();

    for (const cancel of ['button', 'escape']) {
      await act(async () => probe.editor.actions.selectNode(id));
      fireEvent.click(view.getByTitle(editTitle));
      await waitFor(() => expect(view.container.querySelector('.ProseMirror')).not.toBeNull());
      await act(async () => probe.editor.actions.setProp(id, (p: Record<string, unknown>) => {
        p.htmlContent = 'Changed';
        p.text = 'Changed';
      }));

      if (cancel === 'button') fireEvent.click(view.getByTitle('Undo changes'));
      else fireEvent.keyDown(view.container.querySelector('.ProseMirror')!, { key: 'Escape' });

      await waitFor(() => expect(view.container.querySelector('.ProseMirror')).toBeNull());
      // Escape finishes editing and keeps what was written
      expect(props(id).htmlContent).toBe(cancel === 'button' ? original : 'Changed');
    }
  });
});
