// PagePress v0.0.27 - 2026-12-30
// Zustand store for builder state management

import { create } from 'zustand';
import type { AutosaveStatus } from '@/hooks/useAutosave';
import type { PreviewViewer } from '@/components/builder/dynamic/canvas';
import type { PseudoClass } from '@/components/builder/inspector/styles/types';

/**
 * Save status, as the autosave controller reports it
 */
export type SaveStatus = AutosaveStatus;

/** Where a new block goes */
export interface InsertTarget {
  parentId: string;
  index: number;
}

/**
 * Builder store state
 */
interface BuilderState {
  // Preview mode
  isPreviewMode: boolean;
  setPreviewMode: (isPreview: boolean) => void;
  /** Whom the preview shows the page to */
  previewViewer: PreviewViewer;
  setPreviewViewer: (viewer: PreviewViewer) => void;
  togglePreviewMode: () => void;

  /** Blocks hidden on the canvas's screen size: faded (false) or left out (true) */
  hideHiddenBlocks: boolean;
  setHideHiddenBlocks: (hide: boolean) => void;

  // Debug/Wireframe mode - shows all container boundaries
  isWireframeMode: boolean;
  setWireframeMode: (enabled: boolean) => void;
  toggleWireframeMode: () => void;

  // Spacing visualizer - shows margin (orange) and padding (green)
  showSpacingVisualizer: boolean;
  setShowSpacingVisualizer: (show: boolean) => void;
  toggleSpacingVisualizer: () => void;

  /** Canvas zoom in percent */
  zoom: number;
  setZoom: (zoom: number) => void;

  /** The pseudo state whose styling is edited */
  pseudoState: PseudoClass;
  setPseudoState: (state: PseudoClass) => void;

  /** The search for adding a block, with the place to add it. null when closed */
  quickInsert: InsertTarget | 'selection' | null;
  openQuickInsert: (target?: InsertTarget) => void;
  closeQuickInsert: () => void;

  /** The command menu or the list of shortcuts, when open */
  dialog: 'commands' | 'shortcuts' | null;
  setDialog: (dialog: 'commands' | 'shortcuts' | null) => void;

  // Save state
  saveStatus: SaveStatus;
  /** Follows `saveStatus` */
  hasUnsavedChanges: boolean;
  setSaveStatus: (status: SaveStatus) => void;
  /** The editor content as last saved. null while content is loading */
  savedContent: string | null;
  setSavedContent: (content: string | null) => void;

  // Selected element (for highlighting in layers)
  selectedNodeId: string | null;
  setSelectedNodeId: (id: string | null) => void;

  // Hovered element in structure tree
  hoveredNodeId: string | null;
  setHoveredNodeId: (id: string | null) => void;

  // Drag state
  isDragging: boolean;
  setIsDragging: (dragging: boolean) => void;

  // Editing state - which element is currently in edit mode (Text/Heading inline editing)
  editingNodeId: string | null;
  setEditingNodeId: (id: string | null) => void;

  // Reset
  reset: () => void;
}

/**
 * Default state values
 */
const defaultState = {
  isPreviewMode: false,
  previewViewer: 'self' as PreviewViewer,
  isWireframeMode: false,
  hideHiddenBlocks: false,
  showSpacingVisualizer: false,
  zoom: 100,
  pseudoState: 'default' as PseudoClass,
  quickInsert: null,
  dialog: null,
  saveStatus: 'saved' as SaveStatus,
  hasUnsavedChanges: false,
  savedContent: null,
  selectedNodeId: null,
  hoveredNodeId: null,
  isDragging: false,
  editingNodeId: null,
};

/**
 * Builder store
 */
export const useBuilderStore = create<BuilderState>((set) => ({
  ...defaultState,

  setPreviewMode: (isPreviewMode) => set({ isPreviewMode }),
  setPreviewViewer: (previewViewer) => set({ previewViewer }),
  togglePreviewMode: () => set((state) => ({ isPreviewMode: !state.isPreviewMode })),

  setHideHiddenBlocks: (hideHiddenBlocks) => set({ hideHiddenBlocks }),

  setWireframeMode: (isWireframeMode) => set({ isWireframeMode }),
  toggleWireframeMode: () => set((state) => ({ isWireframeMode: !state.isWireframeMode })),

  setShowSpacingVisualizer: (showSpacingVisualizer) => set({ showSpacingVisualizer }),
  toggleSpacingVisualizer: () => set((state) => ({ showSpacingVisualizer: !state.showSpacingVisualizer })),

  setZoom: (zoom) => set({ zoom }),
  setPseudoState: (pseudoState) => set({ pseudoState }),
  openQuickInsert: (target) => set({ quickInsert: target ?? 'selection' }),
  closeQuickInsert: () => set({ quickInsert: null }),

  setDialog: (dialog) => set({ dialog }),

  setSaveStatus: (saveStatus) => set({ saveStatus, hasUnsavedChanges: saveStatus !== 'saved' }),
  setSavedContent: (savedContent) => set({ savedContent }),

  setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
  setHoveredNodeId: (hoveredNodeId) => set({ hoveredNodeId }),

  setIsDragging: (isDragging) => set({ isDragging }),

  setEditingNodeId: (editingNodeId) => set({ editingNodeId }),

  reset: () => set(defaultState),
}));
