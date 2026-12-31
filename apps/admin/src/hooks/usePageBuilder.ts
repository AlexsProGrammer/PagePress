// PagePress v0.0.26 - 2026-12-30
// Loading a page into the builder, and saving its draft, publishing and restoring it

import { useCallback, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, documentsOf, getDocument, type DocumentKind, type Page } from '@/api';

type Content = Record<string, unknown>;

/**
 * The page is fetched once and then only changed by what this builder does itself.
 * A background refetch would take over somebody else's version number without their
 * content, and the next save would overwrite their work without a conflict.
 */
export function usePageBuilder(pageId: string, kind: DocumentKind = 'page') {
  const endpoints = documentsOf(kind);
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => [kind, pageId], [kind, pageId]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const { data: page, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => getDocument(kind, pageId),
    enabled: !!pageId,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  /** One write at a time, so that each one knows the version the last one made */
  const enqueue = useCallback(<T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task, task);
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  const current = useCallback(() => queryClient.getQueryData<Page>(queryKey)!, [queryClient, queryKey]);
  const patch = useCallback(
    (changes: Partial<Page>) => queryClient.setQueryData<Page>(queryKey, (old) => old && { ...old, ...changes }),
    [queryClient, queryKey],
  );

  /** Read the page again and return what the editor should show */
  const fetchPage = useCallback(async (): Promise<Content> => {
    const fresh = await getDocument(kind, pageId);
    queryClient.setQueryData(queryKey, fresh);
    return fresh.draftJson ?? fresh.contentJson ?? {};
  }, [kind, pageId, queryClient, queryKey]);

  const actions = useMemo(() => ({
    saveDraft: (contentJson: Content, keepReplaced?: boolean) => enqueue(async () => {
      const result = await endpoints.saveDraft(pageId, { contentJson, baseVersion: current().version!, keepReplaced });
      patch({ version: result.version, draftJson: result.hasDraft ? contentJson : null });
    }),
    publish: () => enqueue(async () => {
      patch((await endpoints.publish(pageId, current().version)).page);
    }),
    unpublish: () => enqueue(async () => {
      patch({ published: (await (kind === 'entry' ? api.entries : api.pages).unpublish(pageId)).page.published });
    }),
    discardDraft: () => enqueue(async () => {
      await endpoints.discardDraft(pageId, current().version);
      return fetchPage();
    }),
    restore: (revisionId: string) => enqueue(async () => {
      const { replacedRevisionId } = await endpoints.restoreRevision(pageId, revisionId, current().version);
      return { content: await fetchPage(), replacedRevisionId };
    }),
    /** Keep content as a revision without saving it as the draft */
    storeRevision: (contentJson: Content) => endpoints.storeRevision(pageId, contentJson),
    /** Give up the own version: take over the one on the server */
    reload: () => enqueue(fetchPage),
    /** Accept that the server is ahead, so that the next save replaces its draft */
    adoptVersion: (version: number) => { patch({ version }); },
  }), [endpoints, kind, pageId, enqueue, current, patch, fetchPage]);

  return { page, isLoading, error: error as Error | null, actions };
}

export type PageActions = ReturnType<typeof usePageBuilder>['actions'];
