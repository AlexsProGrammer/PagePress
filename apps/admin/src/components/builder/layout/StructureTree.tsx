// The structure of the page as one tree: search, rename, drag and drop, several at once, hide,
// marks for what is special about an element, and the context menu of the canvas

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '@craftjs/core';
import {
  Box, ChevronDown, ChevronRight, Code2, Columns, Database, Eye, EyeOff, Globe, Heading1, Image, LayoutGrid,
  LayoutPanelTop, Link as LinkIcon, List, MousePointer2, Minus, MoveVertical, Play, Rows, Split, Tag, Type,
} from 'lucide-react';
import { DEVICES, GLOBAL_ELEMENT_TYPE, type Device } from '@pagepress/types';
import { Input } from '@/components/ui/input';
import { useBuilderStore } from '@/stores/builder';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { ElementMetadata } from '../inspector/sidebar/types';
import { useBreakpointStore } from '../responsive/breakpointStore';
import { canvasDevice } from '../dynamic/canvas';
import { revealNode } from '../blocks/insert';
import { BuilderContextMenu } from './ContextMenu';
import { t } from '@/i18n';

const ICONS: Record<string, React.ElementType> = {
  Container: Box, Div: Box, Section: LayoutPanelTop, Row: Columns, Column: Rows, Text: Type, Heading: Heading1,
  Image, Video: Play, Button: MousePointer2, Link: LinkIcon, HTMLBlock: Code2, Divider: Minus, Spacer: MoveVertical,
  Icon: LayoutGrid, IconBox: LayoutGrid, List, GlobalElement: Globe,
};

type Position = 'before' | 'after' | 'inside';
interface Drop { id: string; position: Position }

/** Sets on which devices the elements are hidden. All of them hides an element everywhere */
function setHidden(setProp: (id: string, cb: (props: Record<string, unknown>) => void) => void, ids: string[], hiddenOn: Device[] | undefined) {
  for (const id of ids) {
    setProp(id, (props) => {
      props.metadata = { ...(props.metadata as ElementMetadata | undefined), hiddenOn };
    });
  }
}

interface RowProps {
  nodeId: string;
  depth: number;
  open: boolean;
  drop: Position | null;
  onToggle: (id: string) => void;
  onSelect: (id: string, e: React.MouseEvent | React.KeyboardEvent) => void;
  onDragStart: (id: string) => void;
  onDrop: () => void;
  onDragOver: (drop: Drop | null) => void;
}

const Row = memo(function Row({ nodeId, depth, open, drop, onToggle, onSelect, onDragStart, onDrop, onDragOver }: RowProps) {
  const breakpoint = useBreakpointStore((s) => s.currentBreakpoint);
  const [editing, setEditing] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const { actions, query, ...node } = useEditor((state) => {
    const data = state.nodes[nodeId]?.data;
    const metadata = data?.props.metadata as ElementMetadata | undefined;
    const rules = data?.props.visibilityRules as { enabled?: boolean } | undefined;
    const bindings = data?.props.dynamicBindings as Record<string, unknown> | undefined;
    return {
      type: data?.name ?? '',
      displayName: data?.displayName ?? data?.name ?? t('Element'),
      customName: metadata?.customName,
      isCanvas: data?.isCanvas === true,
      hasChildren: (data?.nodes.length ?? 0) > 0,
      selected: state.events.selected.has(nodeId),
      hasClass: (metadata?.appliedClasses?.length ?? 0) > 0,
      hasCondition: rules?.enabled === true,
      hasDynamic: Object.keys(bindings ?? {}).length > 0,
      hiddenOn: (metadata?.hiddenOn ?? []).join(','),
    };
  });

  useEffect(() => {
    if (node.selected) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [node.selected]);

  const isRoot = nodeId === 'ROOT';
  const hiddenOn = node.hiddenOn ? (node.hiddenOn.split(',') as Device[]) : [];
  const hiddenEverywhere = DEVICES.every((device) => hiddenOn.includes(device));
  const name = isRoot ? t('Page') : node.customName || t(node.displayName);
  const Icon = ICONS[node.type] ?? Box;

  const commit = () => {
    if (editing === null) return;
    const next = editing.trim() || undefined;
    setEditing(null);
    if (next === node.customName) return;
    actions.setProp(nodeId, (props: Record<string, unknown>) => {
      props.metadata = { ...(props.metadata as ElementMetadata | undefined), customName: next };
    });
    toast.success(t('Element renamed'));
  };

  const marks = [
    { show: node.hasClass, icon: Tag, label: t('Has a class') },
    { show: node.hasCondition, icon: Split, label: t('Has a condition') },
    { show: node.hasDynamic, icon: Database, label: t('Uses dynamic data') },
    { show: node.type === GLOBAL_ELEMENT_TYPE, icon: Globe, label: t('Global element') },
    { show: hiddenOn.includes(canvasDevice(breakpoint)), icon: EyeOff, label: t('Hidden on this device') },
  ];

  return (
    <div
      ref={ref}
      role="treeitem"
      tabIndex={0}
      aria-level={depth + 1}
      aria-selected={node.selected}
      aria-expanded={node.hasChildren ? open : undefined}
      draggable={!isRoot && editing === null}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', nodeId);
        onDragStart(nodeId);
      }}
      onDragEnd={() => onDragOver(null)}
      onDragOver={(e) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const y = (e.clientY - rect.top) / rect.height;
        const inside = node.isCanvas && (isRoot || (y > 0.25 && y < 0.75));
        onDragOver({ id: nodeId, position: inside ? 'inside' : y < 0.5 ? 'before' : 'after' });
      }}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
      onClick={(e) => onSelect(nodeId, e)}
      onDoubleClick={() => { if (!isRoot) setEditing(node.customName ?? ''); }}
      onContextMenu={() => { if (!node.selected) actions.selectNode(nodeId); }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onSelect(nodeId, e);
        } else if (e.key === 'F2' && !isRoot) {
          e.preventDefault();
          setEditing(node.customName ?? '');
        }
      }}
      className={cn(
        'group relative flex cursor-pointer items-center gap-1 rounded px-1 py-1 text-xs',
        node.selected ? 'bg-blue-500/20 font-medium text-blue-800 dark:text-blue-200' : 'hover:bg-muted',
        drop === 'before' && 'border-t-2 border-blue-500',
        drop === 'after' && 'border-b-2 border-blue-500',
        drop === 'inside' && 'ring-2 ring-inset ring-blue-500',
      )}
      style={{ paddingLeft: depth * 12 + 4 }}
    >
      {node.hasChildren ? (
        <button
          type="button"
          aria-label={`${open ? t('Close') : t('Open')} ${name}`}
          className="rounded p-0.5 hover:bg-muted"
          onClick={(e) => { e.stopPropagation(); onToggle(nodeId); }}
        >
          {open ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
        </button>
      ) : <span className="w-4" />}
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {editing !== null ? (
        <Input
          autoFocus
          aria-label={t('Element name')}
          value={editing}
          placeholder={t(node.displayName)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setEditing(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') setEditing(null);
          }}
          className="h-5 flex-1 px-1 py-0 text-xs"
        />
      ) : (
        <span className={cn('flex-1 truncate', hiddenEverywhere && 'line-through opacity-70')}>{name}</span>
      )}
      {marks.filter((mark) => mark.show).map(({ icon: Mark, label }) => (
        <span key={label} role="img" aria-label={label} title={label} className="shrink-0">
          <Mark className="size-3 text-muted-foreground" aria-hidden="true" />
        </span>
      ))}
      {!isRoot && (
        <button
          type="button"
          aria-label={`${hiddenEverywhere ? t('Show') : t('Hide')} ${name}`}
          title={hiddenEverywhere ? t('Show on the website') : t('Hide on the website')}
          className={cn('shrink-0 rounded p-0.5 hover:bg-muted focus-visible:opacity-100 group-hover:opacity-100', hiddenEverywhere ? 'opacity-100' : 'opacity-0')}
          onClick={(e) => {
            e.stopPropagation();
            // With several selected, the eye of one of them acts on all
            const selected = [...query.getEvent('selected').all()];
            setHidden(actions.setProp, node.selected ? selected : [nodeId], hiddenEverywhere ? undefined : [...DEVICES]);
          }}
        >
          {hiddenEverywhere ? <EyeOff className="size-3" aria-hidden="true" /> : <Eye className="size-3" aria-hidden="true" />}
        </button>
      )}
    </div>
  );
});

export function StructureTree() {
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [drop, setDrop] = useState<Drop | null>(null);
  const dragged = useRef<string | null>(null);
  const anchor = useRef<string | null>(null);
  const editingNodeId = useBuilderStore((s) => s.editingNodeId);

  const { actions, query, nodes, selectedKey } = useEditor((state) => ({
    nodes: state.nodes,
    selectedKey: [...state.events.selected].join(' '),
  }));
  // The rows that are shown. Rows render again only when their own element changes
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list: Array<{ id: string; depth: number }> = [];
    const walk = (id: string, depth: number): boolean => {
      const data = nodes[id]?.data;
      if (!data) return false;
      const at = list.length;
      list.push({ id, depth });
      const name = (data.props.metadata as ElementMetadata | undefined)?.customName ?? '';
      let matches = !needle || `${name} ${data.displayName}`.toLowerCase().includes(needle);
      // A search looks into closed branches too
      if (needle || !closed.has(id)) {
        for (const child of data.nodes) matches = walk(child, depth + 1) || matches;
      }
      if (!matches) list.length = at;
      return matches;
    };
    walk('ROOT', 0);
    return list;
  }, [nodes, search, closed]);

  // What is selected on the canvas must be visible in the tree
  const [seen, setSeen] = useState('');
  if (seen !== selectedKey) {
    setSeen(selectedKey);
    const hiding = selectedKey.split(' ').filter(Boolean)
      .flatMap((id) => (query.node(id).get() ? query.node(id).ancestors(true) : []))
      .filter((id) => closed.has(id));
    if (hiding.length > 0) setClosed(new Set([...closed].filter((id) => !hiding.includes(id))));
  }

  // The handlers stay the same, so that rows do not render again for nothing
  const latest = useRef({ visible, drop });
  useEffect(() => {
    latest.current = { visible, drop };
  });

  const onToggle = useCallback((id: string) => {
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const onSelect = useCallback((id: string, e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    const selected = [...query.getEvent('selected').all()];
    if (e.shiftKey && anchor.current) {
      const ids = latest.current.visible.map((row) => row.id);
      const [from, to] = [ids.indexOf(anchor.current), ids.indexOf(id)].sort((a, b) => a - b);
      actions.selectNode(ids.slice(Math.max(0, from!), to! + 1).filter((other) => other !== 'ROOT'));
      return;
    }
    anchor.current = id;
    if (e.ctrlKey || e.metaKey) {
      actions.selectNode(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected.filter((other) => other !== 'ROOT'), id]);
      return;
    }
    actions.selectNode(id);
    revealNode(query, id);
  }, [actions, query]);

  const onDragStart = useCallback((id: string) => { dragged.current = id; }, []);
  const onDragOver = useCallback((next: Drop | null) => {
    setDrop((current) => (current?.id === next?.id && current?.position === next?.position ? current : next));
  }, []);

  const onDrop = useCallback(() => {
    const from = dragged.current;
    const target = latest.current.drop;
    dragged.current = null;
    setDrop(null);
    if (!from || !target) return;

    const selected = [...query.getEvent('selected').all()];
    const picked = selected.includes(from) ? selected : [from];
    // Inside each other, only the outer one moves; the order stays that of the tree
    const moving = latest.current.visible.map((row) => row.id).filter((id) =>
      picked.includes(id) && id !== 'ROOT' && !query.node(id).ancestors(true).some((up) => picked.includes(up)));
    const parentId = target.position === 'inside' ? target.id : query.node(target.id).get().data.parent;
    if (!parentId || moving.includes(target.id) || [parentId, ...query.node(parentId).ancestors(true)].some((id) => moving.includes(id))) return;

    try {
      let next: string | undefined = target.position === 'before' ? target.id : undefined;
      if (target.position === 'after') {
        const siblings = query.node(parentId).get().data.nodes;
        next = siblings.slice(siblings.indexOf(target.id) + 1).find((id) => !moving.includes(id));
      }
      for (const id of moving) {
        const siblings = query.node(parentId).get().data.nodes;
        actions.move(id, parentId, next ? siblings.indexOf(next) : siblings.length);
      }
    } catch (error) {
      toast.error(t('Failed to move'), { description: error instanceof Error ? error.message : undefined });
    }
  }, [actions, query]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b p-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search structure...')} aria-label={t('Search structure')} className="h-8 text-sm" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {visible.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('Nothing found')}</p>}
        {/* While text is edited, the canvas menu must not take over */}
        <BuilderContextMenu>
          <div role="tree" aria-label={t('Page structure')} aria-multiselectable="true" data-editing={editingNodeId ?? undefined}>
            {visible.map(({ id, depth }) => (
              <Row
                key={id}
                nodeId={id}
                depth={depth}
                open={search !== '' || !closed.has(id)}
                drop={drop?.id === id ? drop.position : null}
                onToggle={onToggle}
                onSelect={onSelect}
                onDragStart={onDragStart}
                onDragOver={onDragOver}
                onDrop={onDrop}
              />
            ))}
          </div>
        </BuilderContextMenu>
      </div>
    </div>
  );
}
