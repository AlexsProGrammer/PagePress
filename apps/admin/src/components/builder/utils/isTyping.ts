/** Whether keys go into a field, so that they must not act as shortcuts */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable
    || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    // Menus, dialogs and lists handle their own keys
    || target.closest('[role="dialog"], [role="menu"], [role="listbox"]') !== null;
}
