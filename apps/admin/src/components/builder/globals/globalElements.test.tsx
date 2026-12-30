// Sections and global elements in a real Craft.js editor

import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Editor, Frame, useEditor, type SerializedNode, type SerializedNodes } from '@craftjs/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { api } from '@/lib/api';
import { componentResolver } from '../resolver';
import { collectTree, insertAfterSelection, templateTree } from '../utils/nodeTree';
import { useGlobalElementActions } from './globalElementActions';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function node(name: string, parent: string | null, nodes: string[] = [], props: Record<string, unknown> = {}): SerializedNode {
  return {
    type: { resolvedName: name },
    isCanvas: ['Container', 'Section', 'Row', 'Column'].includes(name),
    props,
    displayName: name,
    custom: {},
    hidden: false,
    parent: parent as string,
    nodes,
    linkedNodes: {},
  };
}

const page = (): SerializedNodes => ({
  ROOT: node('Container', null, ['sec', 'last']),
  sec: node('Section', 'ROOT', ['row']),
  row: node('Row', 'sec', ['a', 'b']),
  a: node('Column', 'row', ['img']),
  b: node('Column', 'row'),
  img: node('Image', 'a', [], { src: '/uploads/x.png' }),
  last: node('Spacer', 'ROOT'),
});

const probe = {} as {
  editor: ReturnType<typeof useEditor>;
  global: ReturnType<typeof useGlobalElementActions>;
};

function Probe() {
  const editor = useEditor();
  const global = useGlobalElementActions();
  useEffect(() => {
    Object.assign(probe, { editor, global });
  });
  return null;
}

async function open(nodes: SerializedNodes) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Editor resolver={componentResolver}>
          <Frame data={JSON.stringify(nodes)} />
          <Probe />
        </Editor>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(probe.editor.query.getNodes().ROOT).toBeDefined());
}

const nodes = () => probe.editor.query.getNodes();
const children = (id: string) => nodes()[id]!.data.nodes;
const names = (ids: string[]) => ids.map((id) => nodes()[id]!.data.name);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('section templates', () => {
  it('inserts a whole section with new IDs after the selected element', async () => {
    await open(page());
    const tree = collectTree(probe.editor.query, 'sec');
    cleanup();
    await open({ ROOT: node('Container', null, ['one', 'two']), one: node('Spacer', 'ROOT'), two: node('Spacer', 'ROOT') });

    act(() => probe.editor.actions.selectNode('one'));
    act(() => { insertAfterSelection(probe.editor.query, probe.editor.actions, templateTree({ ...tree })); });

    const [first, inserted, last] = children('ROOT');
    expect([first, last]).toEqual(['one', 'two']);
    expect(inserted).not.toBe('sec');
    const [row] = children(inserted!);
    const [a, b] = children(row!);
    expect(names([inserted!, row!, a!, b!, ...children(a!)])).toEqual(['Section', 'Row', 'Column', 'Column', 'Image']);
  });

  it('inserts an entry of an earlier version without its missing children', async () => {
    await open({ ROOT: node('Container', null) });

    act(() => {
      insertAfterSelection(probe.editor.query, probe.editor.actions, templateTree({ ...node('Section', 'ROOT', ['gone']) }));
    });

    const [section] = children('ROOT');
    expect(names([section!])).toEqual(['Section']);
    expect(children(section!)).toEqual([]);
  });
});

describe('global elements', () => {
  const element = (id: string) => ({
    globalElement: {
      id,
      title: 'Box',
      contentJson: {
        ROOT: node('Container', null, ['h']),
        h: node('Heading', 'ROOT', [], { text: 'Shared', level: 2 }),
      },
    },
  });

  it('makes an element global and undoes that in one step', async () => {
    vi.spyOn(api.globalElements, 'create').mockResolvedValue(element('g1') as never);
    vi.spyOn(api.globalElements, 'render').mockResolvedValue({ name: 'Box', hasDraft: false, html: '<p>x</p>', css: '' });
    await open(page());

    await act(() => probe.global.makeGlobal('sec', 'Box'));

    const [reference, last] = children('ROOT');
    expect(last).toBe('last');
    expect(nodes()[reference!]!.data.props.globalElementId).toBe('g1');
    expect(nodes().img).toBeUndefined();
    expect(vi.mocked(api.globalElements.create).mock.calls[0]![0].tree).toMatchObject({ rootId: 'sec' });

    act(() => probe.editor.actions.history.undo());
    expect(children('ROOT')).toEqual(['sec', 'last']);
    expect(nodes().img).toBeDefined();
    expect(probe.editor.query.history.canUndo()).toBe(false);
  });

  it('detaches a reference into ordinary elements', async () => {
    vi.spyOn(api.globalElements, 'get').mockResolvedValue(element('g1') as never);
    vi.spyOn(api.globalElements, 'render').mockResolvedValue({ name: 'Box', hasDraft: false, html: '', css: '' });
    await open({
      ROOT: node('Container', null, ['ref', 'last']),
      ref: node('GlobalElement', 'ROOT', [], { globalElementId: 'g1' }),
      last: node('Spacer', 'ROOT'),
    });

    await act(() => probe.global.detach('ref'));

    const [copy, last] = children('ROOT');
    expect(last).toBe('last');
    expect(copy).not.toBe('h');
    expect(nodes()[copy!]!.data.props.text).toBe('Shared');
    expect(nodes().ref).toBeUndefined();
  });
});
