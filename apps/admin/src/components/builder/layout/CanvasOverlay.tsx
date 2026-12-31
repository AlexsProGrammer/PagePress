// What the builder draws over the canvas: the "+" line between elements and the handles to drag spacing

import { useEffect, useState, type RefObject } from 'react';
import { useEditor } from '@craftjs/core';
import { Plus } from 'lucide-react';
import { editStyle, viewAt, type BreakpointName, type StyleBag } from '@pagepress/types';
import { useBuilderStore } from '@/stores/builder';
import { useStyleClassStore } from '@/stores/styleClasses';
import { useBreakpointStore } from '../responsive/breakpointStore';
import type { AdvancedStyling } from '../inspector/styles/types';
import type { EditorQuery } from '../utils/nodeTree';
import { t } from '@/i18n';

interface Box { top: number; left: number; width: number; height: number }

/** Where an element is, in the pixels of the layer the overlay is drawn in */
function boxOf(element: HTMLElement, layer: HTMLElement, zoom: number): Box {
  const rect = element.getBoundingClientRect();
  const base = layer.getBoundingClientRect();
  const scale = zoom / 100;
  return {
    top: (rect.top - base.top) / scale,
    left: (rect.left - base.left) / scale,
    width: rect.width / scale,
    height: rect.height / scale,
  };
}

/** The box of an element, measured again after every change, scroll and resize */
function useBox(id: string | undefined, layer: RefObject<HTMLElement | null>, query: EditorQuery, version: unknown): Box | null {
  const zoom = useBuilderStore((s) => s.zoom);
  const breakpoint = useBreakpointStore((s) => s.currentBreakpoint);
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = id && id !== 'ROOT' ? query.node(id).get()?.dom : null;
        setBox(element && layer.current ? boxOf(element, layer.current, zoom) : null);
      });
    };
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [id, layer, query, zoom, breakpoint, version]);

  return box;
}

/** A line with a "+" below the element under the mouse, and above it when it is the first one */
function InsertLines({ layer }: { layer: RefObject<HTMLElement | null> }) {
  const { hovered, nodes, query } = useEditor((state) => ({
    hovered: [...state.events.hovered][0],
    nodes: state.nodes,
  }));
  const openQuickInsert = useBuilderStore((s) => s.openQuickInsert);
  const box = useBox(hovered, layer, query, nodes);
  const parentId = hovered ? nodes[hovered]?.data.parent : null;
  if (!box || !hovered || !parentId) return null;

  const siblings = nodes[parentId]!.data.nodes;
  const index = siblings.indexOf(hovered);
  const line = (top: number, at: number, label: string) => (
    <div key={label} className="pointer-events-none absolute z-40 flex h-0 items-center justify-center border-t-2 border-blue-500/60" style={{ top, left: box.left, width: box.width }}>
      <button
        type="button"
        aria-label={label}
        className="pointer-events-auto absolute flex size-5 items-center justify-center rounded-full bg-blue-600 text-white shadow"
        onClick={(e) => { e.stopPropagation(); openQuickInsert({ parentId, index: at }); }}
      >
        <Plus className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <>
      {index === 0 && line(box.top, 0, t('Add an element before'))}
      {line(box.top + box.height, index + 1, t('Add an element after'))}
    </>
  );
}

type Kind = 'padding' | 'margin';
type Side = 'top' | 'right' | 'bottom' | 'left';

const HANDLES: Array<{ kind: Kind; side: Side }> = [
  { kind: 'padding', side: 'top' },
  { kind: 'padding', side: 'right' },
  { kind: 'padding', side: 'bottom' },
  { kind: 'padding', side: 'left' },
  { kind: 'margin', side: 'top' },
  { kind: 'margin', side: 'bottom' },
];

const STEP = 8;

/** Handles on the selected element: drag (or arrow keys) to change padding and margin */
function SpacingHandles({ layer }: { layer: RefObject<HTMLElement | null> }) {
  const { selected, nodes, actions, query } = useEditor((state) => ({
    selected: state.events.selected.size === 1 ? [...state.events.selected][0] : undefined,
    nodes: state.nodes,
  }));
  const zoom = useBuilderStore((s) => s.zoom);
  const box = useBox(selected, layer, query, nodes);
  const [dragging, setDragging] = useState<string | null>(null);
  if (!box || !selected) return null;

  /** The value the element has now, from the page as it is shown */
  const current = (kind: Kind, side: Side) => {
    const element = query.node(selected).get().dom;
    return element ? Math.round(parseFloat(getComputedStyle(element).getPropertyValue(`${kind}-${side}`)) || 0) : 0;
  };

  const write = (kind: Kind, side: Side, pixels: number) => {
    const breakpoint = useBreakpointStore.getState().currentBreakpoint as BreakpointName;
    const { pseudoState } = useBuilderStore.getState();
    const classes = useStyleClassStore.getState();
    const editing = classes.classes.find((c) => c.id === classes.editingId);
    const props = query.node(selected).get().data.props;
    const bag: StyleBag = editing?.styling ?? {
      advancedStyling: props.advancedStyling,
      pseudoStateStyling: props.pseudoStateStyling,
      breakpointStyling: props.breakpointStyling,
    };
    const layout = (viewAt(bag, breakpoint, pseudoState) as AdvancedStyling).layout ?? {};
    const value = {
      ...layout,
      [kind]: { top: '', right: '', bottom: '', left: '', ...layout[kind], linked: false, [side]: `${pixels}px` },
    };
    const next = editStyle(bag, { breakpoint, pseudoState, category: 'layout', value });
    if (editing) {
      classes.setStyling(editing.id, next);
      return;
    }
    // One undo step for one drag
    actions.history.throttle(1000).setProp(selected, (nodeProps: Record<string, unknown>) => {
      for (const key of ['advancedStyling', 'pseudoStateStyling', 'breakpointStyling'] as const) {
        if (next[key] !== undefined) nodeProps[key] = next[key];
      }
    });
  };

  /** Dragging away from the content makes the space bigger for margin, smaller for padding */
  const direction = (kind: Kind, side: Side) => (kind === 'padding' ? 1 : -1) * (side === 'top' || side === 'left' ? 1 : -1);

  const startDrag = (kind: Kind, side: Side) => (start: React.PointerEvent) => {
    start.preventDefault();
    start.stopPropagation();
    const from = current(kind, side);
    const vertical = side === 'top' || side === 'bottom';
    const move = (e: PointerEvent) => {
      const delta = (vertical ? e.clientY - start.clientY : e.clientX - start.clientX) / (zoom / 100);
      const pixels = Math.round(from + delta * direction(kind, side));
      const next = kind === 'padding' ? Math.max(0, pixels) : pixels;
      setDragging(`${kind} ${side}: ${next}px`);
      write(kind, side, next);
    };
    const up = () => {
      setDragging(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onKeyDown = (kind: Kind, side: Side) => (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? STEP : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -STEP : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const next = current(kind, side) + step;
    write(kind, side, kind === 'padding' ? Math.max(0, next) : next);
  };

  const place = (kind: Kind, side: Side): React.CSSProperties => {
    const inset = kind === 'padding' ? 6 : -8;
    if (side === 'top') return { top: box.top + inset, left: box.left + box.width / 2 - 12, width: 24, height: 5 };
    if (side === 'bottom') return { top: box.top + box.height - inset - 5, left: box.left + box.width / 2 - 12, width: 24, height: 5 };
    if (side === 'left') return { top: box.top + box.height / 2 - 12, left: box.left + inset, width: 5, height: 24 };
    return { top: box.top + box.height / 2 - 12, left: box.left + box.width - inset - 5, width: 5, height: 24 };
  };

  return (
    <>
      {HANDLES.map(({ kind, side }) => (
        <button
          key={`${kind}-${side}`}
          type="button"
          aria-label={t('Drag {{kind}} {{side}}', { kind: kind, side: side })}
          title={`${kind} ${side}`}
          onPointerDown={startDrag(kind, side)}
          onKeyDown={onKeyDown(kind, side)}
          onClick={(e) => e.stopPropagation()}
          className={`absolute z-40 rounded-full ${kind === 'padding' ? 'bg-green-600' : 'bg-orange-500'} ${side === 'top' || side === 'bottom' ? 'cursor-ns-resize' : 'cursor-ew-resize'}`}
          style={place(kind, side)}
        />
      ))}
      {dragging && (
        <span role="status" className="absolute z-50 rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background" style={{ top: box.top + 4, left: box.left + 4 }}>
          {dragging}
        </span>
      )}
    </>
  );
}

export function CanvasOverlay({ layer }: { layer: RefObject<HTMLElement | null> }) {
  const isPreview = useBuilderStore((s) => s.isPreviewMode);
  const editing = useBuilderStore((s) => s.editingNodeId);
  if (isPreview || editing) return null;
  return (
    <>
      <InsertLines layer={layer} />
      <SpacingHandles layer={layer} />
    </>
  );
}
