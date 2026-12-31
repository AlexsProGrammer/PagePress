// Every shortcut of the list, on the canvas, with the focus in an input and in the code editor

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { toast } from 'sonner';
import { useBuilderStore } from '@/stores/builder';
import { useBuilderLayoutStore } from '@/stores/builderLayout';
import { formatCombo, matchShortcut, SHORTCUTS, shortcutLabel, type Combo, type ShortcutId } from './shortcuts';
import { autosave, content, kids, node, openBuilder, probe, props, run, select, selected, typeOf } from './test-utils';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() } }));

const page = () => ({
  ROOT: node('Container', undefined, ['box', 'btn']),
  box: node('Container', 'ROOT', ['one', 'two', 'three']),
  one: node('Text', 'box', [], { text: 'One', htmlContent: '<p>One</p>' }),
  two: node('Button', 'box', [], { text: 'Two' }),
  three: node('Button', 'box', [], { text: 'Three' }),
  btn: node('Button', 'ROOT', [], { text: 'Last', advancedStyling: { background: { color: '#ff0000' } } }),
});

const comboOf = (id: ShortcutId): Combo => SHORTCUTS.find((s) => s.id === id)!.keys[0];

function press(id: ShortcutId, target: Element | Window = document.body) {
  const combo = comboOf(id);
  return fireEvent.keyDown(target, { key: combo.key, ctrlKey: !!combo.mod, altKey: !!combo.alt, shiftKey: !!combo.shift });
}
const keys = async (id: ShortcutId, target?: Element) => run(() => { press(id, target); });

beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  useBuilderStore.getState().reset();
  useBuilderLayoutStore.setState({ panel: null });
  await openBuilder(page());
});

describe('the list', () => {
  it('finds every shortcut by its own keys, and no two share them', () => {
    const seen = new Set<string>();
    for (const shortcut of SHORTCUTS) {
      for (const combo of shortcut.keys as readonly Combo[]) {
        const event = new KeyboardEvent('keydown', { key: combo.key, ctrlKey: combo.mod, altKey: combo.alt, shiftKey: combo.shift });
        expect(matchShortcut(event), shortcut.id).toBe(shortcut.id);
        expect(seen.has(formatCombo(combo, false))).toBe(false);
        seen.add(formatCombo(combo, false));
      }
    }
  });

  it('shows Cmd instead of Ctrl on a Mac, and takes the Cmd key', () => {
    expect(shortcutLabel('copy', true)).toBe('Cmd+C');
    expect(shortcutLabel('copy', false)).toBe('Ctrl+C');
    expect(matchShortcut(new KeyboardEvent('keydown', { key: 'd', metaKey: true }))).toBe('duplicate');
    // With Option a Mac sends another character
    expect(matchShortcut(new KeyboardEvent('keydown', { key: 'ç', code: 'KeyC', metaKey: true, altKey: true }))).toBe('copyStyle');
  });
});

describe('on the canvas', () => {
  it('saves', async () => {
    await keys('save');
    expect(autosave.flush).toHaveBeenCalled();
  });

  it('copies, pastes, cuts and duplicates', async () => {
    await select('two');
    await keys('copy');
    expect(toast.success).toHaveBeenCalledWith('Element copied');

    // Paste is left to the browser, which sends a paste event
    expect(press('paste')).toBe(true);
    await run(() => { fireEvent.paste(document.body, { clipboardData: { getData: () => '', files: [] } }); });
    expect(kids('box')).toHaveLength(4);

    await select('three');
    await keys('cut');
    expect(content().three).toBeUndefined();

    await select('two');
    await keys('duplicate');
    expect(kids('box')).toHaveLength(4);
  });

  it('copies and pastes only the style', async () => {
    await select('btn');
    await keys('copyStyle');
    await select('two');
    await keys('pasteStyle');
    expect(props('two').advancedStyling).toEqual({ background: { color: '#ff0000' } });
    expect(props('two').text).toBe('Two');
  });

  it('undoes and redoes', async () => {
    await select('two');
    await keys('delete');
    expect(content().two).toBeUndefined();
    await keys('undo');
    expect(content().two).toBeDefined();
    await keys('redo');
    expect(content().two).toBeUndefined();
    await keys('undo');
    await run(() => { fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true }); });
    expect(content().two).toBeUndefined();
  });

  it('walks through the elements', async () => {
    await select('two');
    await keys('previous');
    expect(selected()).toEqual(['one']);
    await keys('next');
    expect(selected()).toEqual(['two']);
    await keys('parent');
    expect(selected()).toEqual(['box']);
    await keys('child');
    expect(selected()).toEqual(['one']);
  });

  it('moves one or several elements', async () => {
    await select('two');
    await keys('moveUp');
    expect(kids('box')).toEqual(['two', 'one', 'three']);
    await keys('moveDown');
    expect(kids('box')).toEqual(['one', 'two', 'three']);

    await select(['one', 'two']);
    await keys('moveDown');
    expect(kids('box')).toEqual(['three', 'one', 'two']);
    await keys('undo');
    expect(kids('box')).toEqual(['one', 'two', 'three']);
  });

  it('wraps in a container, as one step', async () => {
    await select(['one', 'two']);
    await keys('wrap');
    const [wrapper, rest] = kids('box');
    expect(typeOf(wrapper!)).toBe('Container');
    expect(kids(wrapper!)).toEqual(['one', 'two']);
    expect(rest).toBe('three');
    await keys('undo');
    expect(kids('box')).toEqual(['one', 'two', 'three']);
  });

  it('deletes and duplicates several', async () => {
    await select(['one', 'two']);
    await keys('duplicate');
    expect(kids('box')).toHaveLength(5);
    await select(['one', 'two']);
    await keys('delete');
    expect(kids('box')).toHaveLength(3);
  });

  it('edits text on Enter; Escape finishes, then selects the parent', async () => {
    await select('one');
    await keys('editText');
    expect(useBuilderStore.getState().editingNodeId).toBe('one');
    await run(() => useBuilderStore.getState().setEditingNodeId(null));
    await select('one');
    await keys('escape');
    expect(selected()).toEqual(['box']);
    await keys('escape');
    expect(selected()).toEqual([]);
  });

  it('opens the search, the commands, the overview, the preview and the panels', async () => {
    await keys('insert');
    expect(useBuilderStore.getState().quickInsert).toBe('selection');
    await keys('commands');
    expect(useBuilderStore.getState().dialog).toBe('commands');
    await keys('help');
    expect(useBuilderStore.getState().dialog).toBe('shortcuts');
    for (const [id, panel] of [['panelAdd', 'add'], ['panelStructure', 'structure'], ['panelTemplates', 'templates'], ['panelMedia', 'media'], ['panelTheme', 'theme']] as const) {
      await keys(id);
      expect(useBuilderLayoutStore.getState().panel).toBe(panel);
    }
    await keys('preview');
    expect(useBuilderStore.getState().isPreviewMode).toBe(true);
    // Nothing on the preview can be changed
    await select('two');
    await keys('delete');
    expect(content().two).toBeDefined();
    await keys('preview');
    expect(useBuilderStore.getState().isPreviewMode).toBe(false);
  });
});

const field = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host.querySelector('[data-target]')!;
};

describe.each([
  ['an input', '<input data-target>'],
  // Monaco types into a textarea or into an element with the role "textbox"
  ['the code editor', '<div class="monaco-editor"><div role="textbox" tabindex="0" data-target></div></div>'],
  ['the toolbar of the code editor', '<div data-code-panel><button data-target>Format</button></div>'],
])('with the focus in %s', (_name, html) => {
  it.each(SHORTCUTS.map((shortcut) => shortcut.id))('"%s" does not act on the page', async (id) => {
    await select('two');
    await run(() => probe.editor.actions.setProp('one', (p: Record<string, unknown>) => { p.text = 'Changed'; }));
    const before = JSON.stringify(content());
    const target = field(html);

    await keys(id, target);

    expect(JSON.stringify(content())).toBe(before);
    expect(selected()).toEqual(['two']);
    const builder = useBuilderStore.getState();
    expect([builder.dialog, builder.quickInsert, builder.isPreviewMode, builder.editingNodeId]).toEqual([null, null, false, null]);
    expect(useBuilderLayoutStore.getState().panel).toBeNull();
    // Saving works from everywhere
    expect(vi.mocked(autosave.flush).mock.calls.length).toBe(id === 'save' ? 1 : 0);
    target.closest('body > div')!.remove();
  });
});
