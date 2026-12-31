// What the builder remembers across visits: the open panel, the panel widths, favourite and recently used blocks

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const LEFT_PANELS = ['add', 'structure', 'templates', 'media', 'theme'] as const;
export type LeftPanel = (typeof LEFT_PANELS)[number] | `plugin:${string}`;

export const PANEL_WIDTH = { left: { min: 220, max: 480, initial: 288 }, right: { min: 280, max: 560, initial: 368 } };

export const CODE_PANEL_HEIGHT = { min: 160, max: 640, initial: 300 };

const RECENT_LIMIT = 4;

export function clampWidth(side: 'left' | 'right', width: number): number {
  const { min, max } = PANEL_WIDTH[side];
  return Math.min(max, Math.max(min, Math.round(width)));
}

interface BuilderLayoutState {
  /** The panel on the left, null when closed */
  panel: LeftPanel | null;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  favourites: string[];
  codeHeight: number;
  setCodeHeight: (height: number) => void;
  recent: string[];
  /** A second click on the same entry closes the panel */
  togglePanel: (panel: LeftPanel) => void;
  setRightOpen: (open: boolean) => void;
  setWidth: (side: 'left' | 'right', width: number) => void;
  toggleFavourite: (id: string) => void;
  addRecent: (id: string) => void;
}

export const useBuilderLayoutStore = create<BuilderLayoutState>()(persist((set) => ({
  panel: 'add',
  rightOpen: true,
  leftWidth: PANEL_WIDTH.left.initial,
  rightWidth: PANEL_WIDTH.right.initial,
  favourites: [],
  codeHeight: CODE_PANEL_HEIGHT.initial,
  setCodeHeight: (height) => set({ codeHeight: Math.min(CODE_PANEL_HEIGHT.max, Math.max(CODE_PANEL_HEIGHT.min, Math.round(height))) }),
  recent: [],
  togglePanel: (panel) => set((state) => ({ panel: state.panel === panel ? null : panel })),
  setRightOpen: (rightOpen) => set({ rightOpen }),
  setWidth: (side, width) => set(side === 'left'
    ? { leftWidth: clampWidth(side, width) }
    : { rightWidth: clampWidth(side, width) }),
  toggleFavourite: (id) => set((state) => ({
    favourites: state.favourites.includes(id) ? state.favourites.filter((f) => f !== id) : [...state.favourites, id],
  })),
  addRecent: (id) => set((state) => ({ recent: [id, ...state.recent.filter((r) => r !== id)].slice(0, RECENT_LIMIT) })),
}), { name: 'pagepress-builder-layout' }));
