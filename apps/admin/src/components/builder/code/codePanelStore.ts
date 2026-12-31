// What the code panel at the bottom of the builder shows

import { create } from 'zustand';

export type CodeTab = 'html' | 'css' | 'javascript';

/** A Code Block, the custom CSS of an element, or the CSS a class becomes (read-only) */
export type CodeTarget =
  | { kind: 'block'; nodeId: string }
  | { kind: 'css'; nodeId: string }
  | { kind: 'class'; classId: string };

interface CodePanelState {
  target: CodeTarget | null;
  tab: CodeTab;
  open: (target: CodeTarget, tab?: CodeTab) => void;
  setTab: (tab: CodeTab) => void;
  close: () => void;
}

export const useCodePanelStore = create<CodePanelState>((set) => ({
  target: null,
  tab: 'html',
  open: (target, tab) => set({ target, tab: tab ?? (target.kind === 'block' ? 'html' : 'css') }),
  setTab: (tab) => set({ tab }),
  close: () => set({ target: null }),
}));
