import { t } from '@/i18n';

// The keyboard shortcuts of the builder. This list is the only source: the key handler, the "?"
// overview, the command menu and the tooltips are made from it

export interface Combo {
  /** `KeyboardEvent.key`, letters in lower case */
  key: string;
  /** Ctrl, or Cmd on a Mac */
  mod?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export type ShortcutGroup = 'Clipboard' | 'History' | 'Selection' | 'Edit' | 'View';

interface ShortcutDef {
  id: string;
  label: string;
  group: ShortcutGroup;
  keys: Combo[];
}

export const SHORTCUTS = [
  { id: 'save', label: t('Save the draft'), group: 'History', keys: [{ key: 's', mod: true }] },
  { id: 'copy', label: t('Copy'), group: 'Clipboard', keys: [{ key: 'c', mod: true }] },
  { id: 'cut', label: t('Cut'), group: 'Clipboard', keys: [{ key: 'x', mod: true }] },
  { id: 'paste', label: t('Paste'), group: 'Clipboard', keys: [{ key: 'v', mod: true }] },
  { id: 'duplicate', label: t('Duplicate'), group: 'Clipboard', keys: [{ key: 'd', mod: true }] },
  { id: 'copyStyle', label: t('Copy style'), group: 'Clipboard', keys: [{ key: 'c', mod: true, alt: true }] },
  { id: 'pasteStyle', label: t('Paste style'), group: 'Clipboard', keys: [{ key: 'v', mod: true, alt: true }] },
  { id: 'undo', label: t('Undo'), group: 'History', keys: [{ key: 'z', mod: true }] },
  { id: 'redo', label: t('Redo'), group: 'History', keys: [{ key: 'z', mod: true, shift: true }, { key: 'y', mod: true }] },
  { id: 'previous', label: t('Select the previous element'), group: 'Selection', keys: [{ key: 'ArrowUp' }] },
  { id: 'next', label: t('Select the next element'), group: 'Selection', keys: [{ key: 'ArrowDown' }] },
  { id: 'parent', label: t('Select the parent'), group: 'Selection', keys: [{ key: 'ArrowLeft' }] },
  { id: 'child', label: t('Select the first child'), group: 'Selection', keys: [{ key: 'ArrowRight' }] },
  { id: 'moveUp', label: t('Move up'), group: 'Edit', keys: [{ key: 'ArrowUp', alt: true }] },
  { id: 'moveDown', label: t('Move down'), group: 'Edit', keys: [{ key: 'ArrowDown', alt: true }] },
  { id: 'wrap', label: t('Wrap in a container'), group: 'Edit', keys: [{ key: 'g', mod: true }] },
  { id: 'delete', label: t('Delete'), group: 'Edit', keys: [{ key: 'Delete' }, { key: 'Backspace' }] },
  { id: 'editText', label: t('Edit text'), group: 'Edit', keys: [{ key: 'Enter' }] },
  { id: 'escape', label: t('Finish editing, select the parent'), group: 'Selection', keys: [{ key: 'Escape' }] },
  { id: 'insert', label: t('Add an element'), group: 'Edit', keys: [{ key: '/' }] },
  { id: 'commands', label: t('Commands and search'), group: 'View', keys: [{ key: 'k', mod: true }] },
  { id: 'preview', label: t('Preview'), group: 'View', keys: [{ key: 'p', mod: true, shift: true }] },
  { id: 'panelAdd', label: t('Add panel'), group: 'View', keys: [{ key: '1' }] },
  { id: 'panelStructure', label: t('Structure panel'), group: 'View', keys: [{ key: '2' }] },
  { id: 'panelTemplates', label: t('Templates panel'), group: 'View', keys: [{ key: '3' }] },
  { id: 'panelMedia', label: t('Media panel'), group: 'View', keys: [{ key: '4' }] },
  { id: 'panelTheme', label: t('Theme panel'), group: 'View', keys: [{ key: '5' }] },
  { id: 'help', label: t('Keyboard shortcuts'), group: 'View', keys: [{ key: '?' }] },
] as const satisfies readonly ShortcutDef[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

const CODES: Record<string, string> = { c: 'KeyC', v: 'KeyV' };

function matches(combo: Combo, e: KeyboardEvent): boolean {
  if (!!combo.mod !== (e.ctrlKey || e.metaKey) || !!combo.alt !== e.altKey) return false;
  // "?" and "/" need Shift on some keyboards
  if (combo.key !== '?' && combo.key !== '/' && !!combo.shift !== e.shiftKey) return false;
  // With Alt, a Mac changes the character, so the physical key counts too
  if (combo.alt && CODES[combo.key] === e.code) return true;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return key === combo.key;
}

export function matchShortcut(e: KeyboardEvent): ShortcutId | null {
  return SHORTCUTS.find((shortcut) => (shortcut.keys as readonly Combo[]).some((combo) => matches(combo, e)))?.id ?? null;
}

export function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.platform);
}

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Delete: t('Del'), Escape: t('Esc'),
};

export function formatCombo(combo: Combo, mac = isMac()): string {
  return [
    combo.mod && (mac ? 'Cmd' : 'Ctrl'),
    combo.alt && (mac ? 'Option' : 'Alt'),
    combo.shift && 'Shift',
    NAMES[combo.key] ?? (combo.key.length === 1 ? combo.key.toUpperCase() : combo.key),
  ].filter(Boolean).join('+');
}

/** The first keys of a shortcut, for menus and tooltips */
export function shortcutLabel(id: ShortcutId, mac = isMac()): string {
  return formatCombo(SHORTCUTS.find((shortcut) => shortcut.id === id)!.keys[0], mac);
}
