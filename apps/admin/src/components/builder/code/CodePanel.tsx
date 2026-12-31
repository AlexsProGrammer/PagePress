// The code panel at the bottom of the builder: HTML, CSS and JavaScript of a Code Block, the
// custom CSS of an element, and the CSS of a class. CSS shows on the canvas while typing.
// JavaScript only runs on "Run", in a frame of its own

import { useEffect, useRef, useState } from 'react';
import { useEditor } from '@craftjs/core';
import { Play, X } from 'lucide-react';
import { styleClassCss } from '@pagepress/types';
import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/useCan';
import { useStyleClassStore } from '@/stores/styleClasses';
import { CODE_PANEL_HEIGHT, useBuilderLayoutStore } from '@/stores/builderLayout';
import { cn } from '@/lib/utils';
import { CodeEditor } from '../editor';
import { CodeLockedNotice } from '../editor/CodeLockedNotice';
import { useBreakpointWidths } from '../global/useTheme';
import type { ElementMetadata } from '../inspector/sidebar/types';
import { useCodePanelStore, type CodeTab } from './codePanelStore';
import { CodeRunner, type RunnerCode } from './CodeRunner';
import { t } from '@/i18n';

const TAB_LABELS: Record<CodeTab, string> = { html: 'HTML', css: 'CSS', javascript: 'JavaScript' };

function ResizeBar() {
  const height = useBuilderLayoutStore((s) => s.codeHeight);
  const setHeight = useBuilderLayoutStore((s) => s.setCodeHeight);
  const start = useRef<{ y: number; height: number } | null>(null);

  return (
    <div
      role="separator"
      aria-label={t('Height of the code panel')}
      aria-orientation="horizontal"
      aria-valuenow={height}
      aria-valuemin={CODE_PANEL_HEIGHT.min}
      aria-valuemax={CODE_PANEL_HEIGHT.max}
      tabIndex={0}
      className="h-1.5 shrink-0 cursor-row-resize bg-border hover:bg-primary focus-visible:bg-primary"
      onPointerDown={(e) => {
        start.current = { y: e.clientY, height };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current) setHeight(start.current.height + start.current.y - e.clientY);
      }}
      onPointerUp={() => { start.current = null; }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        setHeight(height + (e.key === 'ArrowUp' ? 20 : -20));
      }}
    />
  );
}

export function CodePanel() {
  const target = useCodePanelStore((s) => s.target);
  const chosen = useCodePanelStore((s) => s.tab);
  const setTab = useCodePanelStore((s) => s.setTab);
  const close = useCodePanelStore((s) => s.close);
  const height = useBuilderLayoutStore((s) => s.codeHeight);
  const canWriteCode = useCan('code.write');
  const cls = useStyleClassStore((s) => (target?.kind === 'class' ? s.classes.find((c) => c.id === target.classId) : undefined));
  const widths = useBreakpointWidths();
  const [run, setRun] = useState<{ count: number; code: RunnerCode } | null>(null);

  const nodeId = target && target.kind !== 'class' ? target.nodeId : null;
  // Looked up below: the collector only runs again when the editor changes, not when the panel does
  const { actions, nodes, selected } = useEditor((state) => ({
    nodes: state.nodes,
    selected: [...state.events.selected][0],
  }));
  const props = nodeId ? nodes[nodeId]?.data.props : undefined;

  // Another element is selected, or the one with the code is gone
  const gone = (nodeId !== null && !props) || (target?.kind === 'class' && !cls);
  const movedOn = nodeId !== null && selected !== undefined && selected !== nodeId;
  useEffect(() => {
    if (gone || movedOn) close();
  }, [gone, movedOn, close]);
  // Closed with the builder
  useEffect(() => () => useCodePanelStore.getState().close(), []);
  const targetKey = target ? `${target.kind}:${nodeId}` : '';
  const [shownFor, setShownFor] = useState(targetKey);
  if (shownFor !== targetKey) {
    setShownFor(targetKey);
    setRun(null);
  }

  if (!target || gone) return null;

  const tabs: CodeTab[] = target.kind === 'block' ? ['html', 'css', 'javascript'] : ['css'];
  const tab = tabs.includes(chosen) ? chosen : tabs[0]!;
  const metadata = props?.metadata as ElementMetadata | undefined;

  const value = target.kind === 'class'
    ? styleClassCss(cls!, widths)
    : target.kind === 'css'
      ? metadata?.customCSS ?? ''
      : (props?.[tab] as string | undefined) ?? '';

  const change = (next: string) => {
    if (next === value || target.kind === 'class') return;
    actions.setProp(target.nodeId, (nodeProps: Record<string, unknown>) => {
      if (target.kind === 'block') {
        nodeProps[tab] = next;
        return;
      }
      const current = nodeProps.metadata as ElementMetadata | undefined;
      nodeProps.metadata = {
        ...current,
        elementId: current?.elementId || target.nodeId,
        appliedClasses: current?.appliedClasses ?? [],
        customCSS: next,
      };
    });
  };

  const title = target.kind === 'block' ? t('Code Block') : target.kind === 'css' ? t('Custom CSS') : `.${cls!.name} (read-only)`;

  return (
    <section aria-label={t('Code panel')} data-code-panel className="flex shrink-0 flex-col border-t bg-background" style={{ height }}>
      <ResizeBar />
      <div className="flex items-center gap-2 border-b px-2 py-1">
        <h2 className="mr-2 text-xs font-semibold">{title}</h2>
        <div role="tablist" aria-label={t('Code language')} className="flex gap-1">
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={cn('rounded px-2 py-0.5 text-xs', tab === id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
              onClick={() => setTab(id)}
            >
              {TAB_LABELS[id]}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {target.kind === 'block' && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={!canWriteCode}
              title={t('Runs the code of this block in a frame of its own, apart from the page')}
              onClick={() => setRun((before) => ({
                count: (before?.count ?? 0) + 1,
                code: {
                  html: (props?.html as string | undefined) ?? '',
                  css: (props?.css as string | undefined) ?? '',
                  javascript: (props?.javascript as string | undefined) ?? '',
                },
              }))}
            >
              <Play className="mr-1 h-3 w-3" />
              {t('Run')}
            </Button>
          )}
          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Close code panel')} onClick={close}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {!canWriteCode && <CodeLockedNotice />}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <CodeEditor
            key={`${targetKey}:${tab}`}
            label={`${TAB_LABELS[tab]} code`}
            value={value}
            onChange={change}
            language={tab}
            height="100%"
            readOnly={!canWriteCode || target.kind === 'class'}
          />
        </div>
        {run && target.kind === 'block' && <CodeRunner key={run.count} code={run.code} onClose={() => setRun(null)} />}
      </div>
    </section>
  );
}
