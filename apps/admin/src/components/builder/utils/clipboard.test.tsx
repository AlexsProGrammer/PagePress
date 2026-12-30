// Copy, cut and paste against a real Craft.js editor with the real blocks

import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { Editor, Frame, useEditor, type SerializedNode, type SerializedNodes } from '@craftjs/core';
import { toast } from 'sonner';
import { componentResolver } from '../resolver';
import { useClipboard } from '../hooks/useClipboard';
import { CLIPBOARD_KEY, readClipboard } from './clipboard';
import { maskUnknownBlocks, serializeEditor } from './missingBlocks';
import { cloneTreeWithFreshIds, type SerializedTree } from './nodeTree';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

function node(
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

const page = (): SerializedNodes => ({
  ROOT: node('Container', undefined, ['sec', 'btn']),
  sec: node('Section', 'ROOT', ['head', 'div'], {
    metadata: { elementId: 'el-sec', customCSS: '#el-sec h2 { color: red } #el-sec-other {} #pp-txt {}' },
  }),
  head: node('Heading', 'sec', [], { text: 'Title', metadata: { elementId: 'el-head' } }),
  div: node('Div', 'sec', ['txt']),
  txt: node('Text', 'div', [], { text: 'Body' }),
  btn: node('Button', 'ROOT', [], { text: 'Go' }),
});

const emptyPage = (): SerializedNodes => ({ ROOT: node('Container', undefined) });

const probe = {} as {
  editor: ReturnType<typeof useEditor>;
  clipboard: ReturnType<typeof useClipboard>;
};

function Probe() {
  const editor = useEditor();
  const clipboard = useClipboard();
  useEffect(() => {
    Object.assign(probe, { editor, clipboard });
  });
  return null;
}

async function open(content: SerializedNodes) {
  cleanup();
  render(
    <Editor resolver={componentResolver}>
      <Probe />
      <Frame data={JSON.stringify(maskUnknownBlocks(content, componentResolver))} />
    </Editor>,
  );
  await waitFor(() => expect(probe.editor.query.getSerializedNodes().ROOT).toBeDefined());
}

const content = () => serializeEditor(probe.editor.query);
const names = (ids: string[]) => ids.map((id) => (content()[id]!.type as { resolvedName: string }).resolvedName);
const run = (action: () => void) => act(async () => action());
const select = (id: string) => run(() => probe.editor.actions.selectNode(id));

/** Every element reachable once, with the right parent and a unique HTML ID */
function expectIntact() {
  const nodes = content();
  const seen: string[] = [];
  const walk = (id: string) => {
    seen.push(id);
    for (const child of nodes[id]!.nodes) {
      expect(nodes[child]?.parent).toBe(id);
      walk(child);
    }
  };
  walk('ROOT');
  expect(seen.sort()).toEqual(Object.keys(nodes).sort());
  const htmlIds = Object.values(nodes)
    .map((n) => (n.props.metadata as { elementId?: string } | undefined)?.elementId)
    .filter(Boolean);
  expect(new Set(htmlIds).size).toBe(htmlIds.length);
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(cleanup);

describe('cloneTreeWithFreshIds', () => {
  it('renews node and HTML IDs, also where custom CSS names them', () => {
    const nodes = page();
    delete nodes.ROOT;
    delete nodes.btn;
    const tree: SerializedTree = { rootId: 'sec', nodes };
    const copy = cloneTreeWithFreshIds(tree);
    const root = copy.nodes[copy.rootId]!;
    const metadata = root.props.metadata as { elementId: string; customCSS: string };
    const textId = Object.keys(copy.nodes).find((id) => copy.nodes[id]!.displayName === 'Text')!;

    expect(Object.keys(copy.nodes)).toHaveLength(4);
    expect(Object.keys(copy.nodes).filter((id) => id in tree.nodes)).toEqual([]);
    expect(root.parent).toBeUndefined();
    expect(metadata.elementId).not.toBe('el-sec');
    expect(metadata.customCSS).toBe(`#${metadata.elementId} h2 { color: red } #el-sec-other {} #pp-${textId} {}`);
    expect(copy.nodes[textId]!.parent).not.toBe('div');
    expect(tree.nodes.sec!.props.metadata).toMatchObject({ elementId: 'el-sec' });
  });

  it('fails loudly on a missing child', () => {
    expect(() => cloneTreeWithFreshIds({ rootId: 'a', nodes: { a: node('Div', undefined, ['gone']) } })).toThrow(/gone/);
  });
});

describe('clipboard', () => {
  it('pastes a heading after a selected button, with unique IDs', async () => {
    await open(page());
    await select('head');
    await run(() => probe.clipboard.copy());
    await select('btn');
    await run(() => probe.clipboard.paste());

    expect(names(content().ROOT!.nodes)).toEqual(['Section', 'Button', 'Heading']);
    expectIntact();
    expect(probe.editor.query.getEvent('selected').first()).toBe(content().ROOT!.nodes[2]);
  });

  it('cuts a section and pastes all of it on another page', async () => {
    await open(page());
    await select('sec');
    await run(() => probe.clipboard.cut());
    expect(Object.keys(content())).toEqual(['ROOT', 'btn']);

    await open(emptyPage());
    await run(() => probe.clipboard.paste());

    const [sectionId] = content().ROOT!.nodes;
    expect(names(content()[sectionId!]!.nodes)).toEqual(['Heading', 'Div']);
    expect(Object.keys(content())).toHaveLength(5);
    expect(Object.values(content()).map((n) => n.props.text)).toEqual(expect.arrayContaining(['Title', 'Body']));
    expectIntact();
  });

  it('restores a cut with one undo step, and removes a paste with one', async () => {
    await open(page());
    await select('sec');
    await run(() => probe.clipboard.cut());
    await run(() => probe.editor.actions.history.undo());
    expect(Object.keys(content()).sort()).toEqual(Object.keys(page()).sort());

    await select('btn');
    await run(() => probe.clipboard.paste());
    expect(Object.keys(content())).toHaveLength(10);
    await run(() => probe.editor.actions.history.undo());
    expect(Object.keys(content())).toHaveLength(6);
  });

  it('pastes a copied section after itself, and into another container', async () => {
    await open(page());
    await select('sec');
    await run(() => probe.clipboard.copy());
    await run(() => probe.clipboard.paste());
    expect(names(content().ROOT!.nodes)).toEqual(['Section', 'Section', 'Button']);

    await select('head');
    await run(() => probe.clipboard.copy());
    await select('div');
    await run(() => probe.clipboard.paste());
    expect(names(content().div!.nodes)).toEqual(['Text', 'Heading']);
    expectIntact();
  });

  it('copies and pastes a block this builder does not have without losing it', async () => {
    const nodes = page();
    nodes.sec!.nodes.push('gallery');
    nodes.gallery = node('Gallery', 'sec', [], { images: ['a.jpg'] });
    await open(nodes);
    expect(content().gallery).toMatchObject({ type: { resolvedName: 'Gallery' }, displayName: 'Gallery' });
    expect(content().gallery!.custom).not.toHaveProperty('missingBlock');

    await select('gallery');
    await run(() => probe.clipboard.copy());
    expect(readClipboard()!.nodes.gallery!.type).toEqual({ resolvedName: 'Gallery' });
    await run(() => probe.clipboard.paste());

    const copies = Object.values(content()).filter((n) => n.displayName === 'Gallery');
    expect(copies).toHaveLength(2);
    expect(copies[1]!.props.images).toEqual(['a.jpg']);
  });

  it('refuses the root element and damaged clipboard content', async () => {
    await open(page());
    await select('ROOT');
    await run(() => probe.clipboard.copy());
    expect(localStorage.getItem(CLIPBOARD_KEY)).toBeNull();

    localStorage.setItem(CLIPBOARD_KEY, '{"type":"pagepress/nodes","version":1,"rootId":"x","nodes":{}}');
    await run(() => probe.clipboard.paste());
    expect(toast.error).toHaveBeenLastCalledWith(expect.stringContaining('cannot be read'));
    expect(Object.keys(content())).toHaveLength(6);
  });

  it('keeps the element when a cut cannot be stored', async () => {
    await open(page());
    await select('sec');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run(() => probe.clipboard.cut());
    expect(Object.keys(content())).toHaveLength(6);
    setItem.mockRestore();
  });
});
