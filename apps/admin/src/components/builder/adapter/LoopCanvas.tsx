// A query loop on the canvas: the design is edited in the first item, with the values of the first
// entry. The other entries show the result as the server renders it

import { useContext, useEffect, useState, type ReactNode } from 'react';
import { useEditor } from '@craftjs/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { errorMessage } from '@/lib/format';
import { useDynamicDataStore } from '../dynamic/dynamicDataStore';
import { ItemContext } from '../dynamic/itemContext';
import { sanitizeHtml } from './clientEnv';
import { t } from '@/i18n';

/** The items of the rendered loop after the first one, which is the editable one */
export function otherItems(html: string): string[] {
  const loop = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-pp-loop]');
  return Array.from(loop?.querySelectorAll(':scope > .pp-loop-item') ?? [], (item) => sanitizeHtml(item.innerHTML, 'rich'));
}

function useDebounced(value: string, delayMs: number): string {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return late;
}

export function LoopCanvas({ nodeId, children }: { nodeId: string; children: ReactNode }) {
  const outer = useContext(ItemContext);
  const exampleId = useDynamicDataStore((s) => s.exampleId);
  // The loop and what is in it, as a tree of its own. Empty while the node is being removed
  const { tree } = useEditor((state, query) => {
    // Without a design there is nothing to repeat
    if (!state.nodes[nodeId]?.data.nodes.length) return { tree: '' };
    const ids = [nodeId, ...query.node(nodeId).descendants(true)];
    const nodes = Object.fromEntries(ids.map((id) => [id, query.node(id).toSerializedNode()]));
    const root = {
      type: { resolvedName: 'Container' }, isCanvas: true, props: {}, displayName: 'Container',
      custom: {}, hidden: false, nodes: [nodeId], linkedNodes: {}, parent: null,
    };
    return { tree: JSON.stringify({ ...nodes, [nodeId]: { ...nodes[nodeId], parent: 'ROOT' }, ROOT: root }) };
  });
  const content = useDebounced(tree, 500);
  const entryId = outer?.id ?? exampleId ?? undefined;

  const preview = useQuery({
    queryKey: ['query', 'preview', content, entryId],
    queryFn: ({ signal }) => api.query.preview({ content: JSON.parse(content) as Record<string, unknown>, entryId }, signal),
    placeholderData: keepPreviousData,
    enabled: !!content,
    retry: false,
  });
  const first = preview.data?.items[0] ?? null;
  if (!tree) return <>{children}</>;

  return (
    <ItemContext.Provider value={first}>
      <div className="pp-loop-item">{children}</div>
      {preview.data && otherItems(preview.data.html).map((html, index) => (
        <div key={index} className="pp-loop-item pointer-events-none opacity-80" dangerouslySetInnerHTML={{ __html: html }} />
      ))}
      {preview.data?.css && <style>{preview.data.css}</style>}
      {preview.data && !first && (
        <p className="text-xs text-muted-foreground" role="status">{t('No published entry matches. Design the item above.')}</p>
      )}
      {preview.error && <p role="alert" className="text-xs text-destructive">{errorMessage(preview.error, t('The loop could not be loaded'))}</p>}
    </ItemContext.Provider>
  );
}
