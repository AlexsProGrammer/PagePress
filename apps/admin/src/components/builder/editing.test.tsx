// Undo of quick changes, copying a style, pasting from the system clipboard, and several elements
// changed at once, against a real Craft.js editor

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { api } from '@/api';
import { copyStyle, pasteStyle } from './utils/styleClipboard';
import { elementsFromText, paragraphs } from './utils/pasteContent';
import { CLIPBOARD_KEY, writeClipboard } from './utils/clipboard';
import { collectTree } from './utils/nodeTree';
import { applyChanges, common, editShared } from './inspector/sidebar/sharedValues';
import { content, kids, node, openBuilder, probe, props, run, select, typeOf } from './test-utils';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() } }));

const styled = {
  text: 'Source',
  href: '/source',
  variant: 'outline',
  advancedStyling: { background: { color: '#111111' } },
  pseudoStateStyling: { hover: { background: { color: '#222222' } } },
  breakpointStyling: { mobile: { layout: { padding: { top: '4px' } } } },
  metadata: { elementId: 'el-a', appliedClasses: ['c1'], customCSS: '#el-a:focus { color: red }' },
};

const page = () => ({
  ROOT: node('Container', undefined, ['a', 'b']),
  a: node('Button', 'ROOT', [], styled),
  b: node('Button', 'ROOT', [], { text: 'Target', href: '/target', variant: 'primary', metadata: { elementId: 'el-b', customName: 'Mine' } }),
});

const setTop = (id: string, top: number) => probe.editor.actions.setProp(id, (p: Record<string, unknown>) => {
  p.advancedStyling = { layout: { padding: { top } } };
});

beforeEach(async () => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  await openBuilder(page());
});

describe('undo', () => {
  it('takes a slider drag from 0 to 100 back in one step', async () => {
    await run(() => setTop('b', 0));
    await run(() => probe.editor.actions.history.clear());
    await run(() => { fireEvent.pointerDown(window); });
    for (let value = 1; value <= 100; value++) await run(() => setTop('b', value));
    await run(() => { fireEvent.pointerUp(window); });

    await run(() => probe.editor.actions.history.undo());
    expect(props('b').advancedStyling).toEqual({ layout: { padding: { top: 0 } } });
    expect(probe.editor.query.history.canUndo()).toBe(false);
  });

  it('keeps changes of different values, and slow changes, apart', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const text = (value: string) => probe.editor.actions.setProp('b', (p: Record<string, unknown>) => { p.text = value; });
    await run(() => text('one'));
    await run(() => setTop('b', 5));
    now.mockReturnValue(5000);
    await run(() => setTop('b', 6));

    await run(() => probe.editor.actions.history.undo());
    expect(props('b').advancedStyling).toEqual({ layout: { padding: { top: 5 } } });
    await run(() => probe.editor.actions.history.undo());
    expect(props('b').advancedStyling).toEqual({});
    expect(props('b').text).toBe('one');
  });

  it('does not add to a step that was undone', async () => {
    await run(() => setTop('b', 1));
    await run(() => probe.editor.actions.history.undo());
    await run(() => setTop('b', 2));
    await run(() => probe.editor.actions.history.undo());
    expect(props('b').advancedStyling).toEqual({});
  });
});

describe('copy and paste of the style', () => {
  it('carries all screens and states, classes and CSS; the content stays', async () => {
    await select('a');
    expect(copyStyle(probe.editor.query)).toBe(true);
    await select('b');
    await run(() => { pasteStyle(probe.editor.query, probe.editor.actions, true); });

    const result = props('b');
    expect(result).toMatchObject({
      text: 'Target',
      href: '/target',
      variant: 'outline',
      advancedStyling: styled.advancedStyling,
      pseudoStateStyling: styled.pseudoStateStyling,
      breakpointStyling: styled.breakpointStyling,
      metadata: { elementId: 'el-b', customName: 'Mine', appliedClasses: ['c1'], customCSS: '#el-b:focus { color: red }' },
    });
  });

  it('leaves the custom CSS alone without the permission for code', async () => {
    await select('a');
    copyStyle(probe.editor.query);
    await select('b');
    await run(() => { pasteStyle(probe.editor.query, probe.editor.actions, false); });
    expect((props('b').metadata as { customCSS?: string }).customCSS).toBeUndefined();
    expect(props('b').advancedStyling).toEqual(styled.advancedStyling);
  });
});

const paste = (text: string, files: File[] = []) => run(() => {
  fireEvent.paste(document.body, { clipboardData: { getData: () => text, files } });
});

describe('pasting from the system clipboard', () => {
  it('makes a heading and texts out of paragraphs, as one step', async () => {
    await paste('A title\n\nThe first paragraph.\n\nThe second one.');
    const added = kids('ROOT').slice(2);
    expect(added.map(typeOf)).toEqual(['Heading', 'Text', 'Text']);
    expect(props(added[0]!).text).toBe('A title');
    await run(() => probe.editor.actions.history.undo());
    expect(kids('ROOT')).toEqual(['a', 'b']);
  });

  it('escapes what is pasted as text', async () => {
    await paste('<img src=x onerror=alert(1)>');
    expect(props(kids('ROOT')[2]!).htmlContent).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  });

  it('adds a picture for its address', async () => {
    await paste('https://example.test/photo.jpg');
    const id = kids('ROOT')[2]!;
    expect(typeOf(id)).toBe('Image');
    expect(props(id).src).toBe('https://example.test/photo.jpg');
  });

  it('uploads a pasted picture', async () => {
    const upload = vi.spyOn(api.media, 'upload').mockResolvedValue({ media: { url: '/uploads/new.png', altText: '' } } as never);
    await paste('', [new File(['x'], 'image.png', { type: 'image/png' })]);
    expect(upload).toHaveBeenCalled();
    await waitFor(() => expect(props(kids('ROOT')[2]!).src).toBe('/uploads/new.png'));
  });

  it('inserts elements copied on another site and lists missing pictures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    const foreign = JSON.stringify({
      type: 'pagepress/nodes', version: 1, rootId: 'x',
      nodes: { x: node('Image', undefined, [], { src: '/uploads/other-site.jpg' }) },
    });
    await paste(foreign);
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(
      '1 image or file is missing on this site',
      expect.objectContaining({ description: '/uploads/other-site.jpg' }),
    ));
    expect(typeOf(kids('ROOT')[2]!)).toBe('Image');
    vi.unstubAllGlobals();
  });

  it('refuses plain HTML elements', () => {
    const bad = JSON.stringify({
      type: 'pagepress/nodes', version: 1, rootId: 'x',
      nodes: { x: { type: 'iframe', isCanvas: false, props: {}, displayName: 'x' } },
    });
    expect(() => elementsFromText(bad)).toThrow();
  });

  it('refuses code without the permission', async () => {
    await openBuilder(page(), []);
    await paste(JSON.stringify({
      type: 'pagepress/nodes', version: 1, rootId: 'x',
      nodes: { x: node('HTMLBlock', undefined, [], { html: '<script>x</script>' }) },
    }));
    expect(kids('ROOT')).toEqual(['a', 'b']);
    expect(toast.error).toHaveBeenCalled();
  });

  it('puts a copied element on the system clipboard as JSON', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    writeClipboard(collectTree(probe.editor.query, 'a'));
    expect(writeText).toHaveBeenCalledWith(localStorage.getItem(CLIPBOARD_KEY));
    vi.unstubAllGlobals();
  });

  it('prefers the copied element when the system clipboard could not be written', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(async () => { throw new Error('denied'); }) } });
    writeClipboard(collectTree(probe.editor.query, 'a'));
    await paste('older text');
    expect(kids('ROOT').map(typeOf)).toEqual(['Button', 'Button', 'Button']);
    expect(content()[kids('ROOT')[2]!]!.props.text).toBe('Source');
    vi.unstubAllGlobals();
  });
});

describe('several elements at once', () => {
  it('shows what they share and writes only what changes', () => {
    const one = { padding: { top: 1, left: 2 } };
    const two = { padding: { top: 9, left: 2 } };
    expect(common([one, two])).toEqual({ padding: { left: 2 } });
    expect(applyChanges(two, { padding: { left: 2 } }, { padding: { left: 5 } })).toEqual({ padding: { top: 9, left: 5 } });

    const bag = { advancedStyling: { layout: { padding: { top: '9px' }, margin: { top: '1px' } } } } as never;
    const next = editShared(bag, { breakpoint: 'desktop', pseudoState: 'default', category: 'layout', before: {}, after: { display: 'flex' } });
    expect(next.advancedStyling?.layout).toEqual({ padding: { top: '9px' }, margin: { top: '1px' }, display: 'flex' });
  });

  it('splits pasted text into paragraphs', () => {
    expect(paragraphs('a\r\nb')).toEqual(['a', 'b']);
    expect(paragraphs('a\nstill a\n\nb')).toEqual(['a\nstill a', 'b']);
  });
});
