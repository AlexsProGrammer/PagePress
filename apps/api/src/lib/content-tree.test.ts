import { describe, expect, it, vi } from 'vitest';
import { repairTree, validateTree, assertElementTree, assertValidTree } from './content-tree.js';
import { renderContentJSON } from './renderer.js';

type Tree = Record<string, Record<string, unknown>>;

function node(type: string, parent: string | undefined, nodes: string[] = [], linkedNodes: Record<string, string> = {}) {
  return { type: { resolvedName: type }, props: type === 'Heading' ? { text: 'Hi' } : {}, parent, nodes, linkedNodes };
}

/** ROOT > sec > (row > col > h, linked: slot), btn */
function nested(): Tree {
  return {
    ROOT: node('Container', undefined, ['sec', 'btn']),
    sec: node('Section', 'ROOT', ['row'], { aside: 'slot' }),
    row: node('Row', 'sec', ['col']),
    col: node('Column', 'row', ['h']),
    h: node('Heading', 'col'),
    slot: node('Div', 'sec'),
    btn: node('Button', 'ROOT'),
  };
}

/** The two broken examples from the audit */
const repeatedChild = (): Tree => ({
  ROOT: node('Container', undefined, ['sec', 'btn', 'btn']),
  sec: node('Section', 'ROOT'),
  btn: node('Button', 'ROOT'),
});
const selfContaining = (): Tree => ({
  ROOT: node('Container', undefined, ['h', 'h']),
  h: node('Container', 'ROOT', ['h']),
});

describe('validateTree', () => {
  it('accepts nested containers, linked nodes and an empty page', () => {
    expect(validateTree(nested())).toEqual([]);
    expect(validateTree({})).toEqual([]);
  });

  it.each([
    ['no ROOT', { a: node('Div', undefined) }, /ROOT element is missing/],
    ['a repeated child', repeatedChild(), /"btn" is listed more than once/],
    ['a self-containing node', selfContaining(), /listed more than once/],
    ['a missing child', { ROOT: node('Container', undefined, ['gone']) }, /does not exist/],
    ['a wrong parent', { ROOT: node('Container', undefined, ['a']), a: node('Div', 'x') }, /names "x" as its parent/],
    ['a detached loop', { ROOT: node('Container', undefined), a: node('Div', 'b', ['b']), b: node('Div', 'a', ['a']) }, /part of a loop/],
    ['an orphan', { ROOT: node('Container', undefined), a: node('Div', 'ROOT') }, /not connected to ROOT/],
    ['a prototype key as child', { ROOT: node('Container', undefined, ['constructor']) }, /does not exist/],
  ])('reports %s', (_name, tree, message) => {
    expect(validateTree(tree).join('\n')).toMatch(message);
  });

  it('refuses with 422', () => {
    expect(() => assertValidTree(repeatedChild())).toThrowError(expect.objectContaining({ statusCode: 422 }));
    expect(() => assertValidTree(node('Section', undefined, ['not-included']))).toThrow();
  });

  it('checks a section template like a page, and allows a single element only where asked', () => {
    const tree = { rootId: 'sec', nodes: { sec: node('Section', undefined, ['a']), a: node('Div', 'sec') } };
    expect(() => assertElementTree(tree)).not.toThrow();
    expect(() => assertElementTree({ ...tree, rootId: 'gone' })).toThrow(/"gone" is missing/);
    expect(() => assertElementTree({ rootId: 'sec', nodes: { sec: tree.nodes.sec } })).toThrow(/does not exist/);

    const single = node('Section', undefined, ['not-included']);
    expect(() => assertElementTree(single, { allowSingleNode: true })).not.toThrow();
    expect(() => assertElementTree(single)).toThrow(/rootId/);
  });
});

describe('repairTree', () => {
  it('leaves a valid tree alone', () => {
    expect(repairTree(nested())).toEqual({ content: nested(), changes: [] });
  });

  it.each([
    ['repeated child', repeatedChild, ['sec', 'btn']],
    ['self-containing node', selfContaining, ['h']],
  ])('repairs a %s', (_name, broken, children) => {
    const input = broken();
    const { content, changes } = repairTree(input);
    expect(validateTree(content)).toEqual([]);
    expect((content.ROOT as { nodes: string[] }).nodes).toEqual(children);
    expect(changes.length).toBeGreaterThan(0);
    expect(input).toEqual(broken());
  });

  it('keeps the child in the element it names as parent', () => {
    const tree = { ...nested(), ROOT: node('Container', undefined, ['h', 'sec', 'btn']) };
    const { content } = repairTree(tree);
    expect((content.col as { nodes: string[] }).nodes).toEqual(['h']);
    expect((content.ROOT as { nodes: string[] }).nodes).toEqual(['sec', 'btn']);
  });

  it('keeps a container that claims its own child as parent', () => {
    const { content } = repairTree({
      ROOT: node('Container', undefined, ['a']),
      a: node('Div', 'b', ['b']),
      b: node('Div', 'a', ['a']),
    });
    expect(validateTree(content)).toEqual([]);
    expect(Object.keys(content)).toEqual(['ROOT', 'a', 'b']);
  });

  it('drops missing and unconnected elements and corrects parents', () => {
    const { content, changes } = repairTree({
      ROOT: node('Container', undefined, ['a', 'gone']),
      a: node('Div', 'nobody'),
      orphan: node('Text', 'ROOT'),
    });
    expect(validateTree(content)).toEqual([]);
    expect(Object.keys(content)).toEqual(['ROOT', 'a']);
    expect(changes).toHaveLength(3);
  });
});

describe('renderer', () => {
  it('renders a damaged tree once instead of crashing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tree = { ROOT: node('Container', undefined, ['a', 'a']), a: node('Div', 'ROOT', ['a', 'h']), h: node('Heading', 'a') };
    expect(renderContentJSON(tree).html.match(/<h\d/g)).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('marks an unknown block with a comment and keeps its children', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tree = {
      ROOT: node('Container', undefined, ['x', 'y']),
      x: node('Gallery--><script>', 'ROOT'),
      y: node('Countdown', 'ROOT', ['h']),
      h: node('Heading', 'y'),
    };
    const { html } = renderContentJSON(tree);
    expect(html).toContain('<!-- PagePress: unknown block "Galleryscript" -->');
    expect(html).toContain('<!-- PagePress: unknown block "Countdown" -->');
    expect(html).toContain('Hi');
    expect(html).not.toContain('<script>');
    warn.mockRestore();
  });
});
