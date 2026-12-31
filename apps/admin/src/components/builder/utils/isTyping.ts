/** Whether keys go into a field, so that they must not act as shortcuts */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    // Menus, dialogs and lists handle their own keys, and so does everything of the code editor
    || target.closest('[role="dialog"], [role="menu"], [role="listbox"], [role="textbox"], [contenteditable="true"], .monaco-editor, [data-code-panel]') !== null;
}

/** Whether the focused control uses this key itself */
export function controlUsesKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (key === 'Enter') return target.closest('button, a[href], summary, [role="button"], [role="tab"], [role="switch"]') !== null;
  return key.startsWith('Arrow') && target.closest('[role="slider"], [role="tablist"], [role="radiogroup"], [role="separator"]') !== null;
}
