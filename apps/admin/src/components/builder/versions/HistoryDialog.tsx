// PagePress v0.0.26 - 2026-12-30
// Older versions of the page, with a preview and a way back

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { documentsOf, type DocumentKind, type RevisionKind } from '@/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { t, dateLocale } from '@/i18n';

const KIND_LABELS: Record<RevisionKind, string> = {
  publish: t('Published'),
  autosave: t('Saved draft'),
  restore: t('Before restore or discard'),
  import: t('Imported'),
};

interface HistoryDialogProps {
  pageId: string;
  kind: DocumentKind;
  onClose: () => void;
  onRestore: (revisionId: string) => void;
}

export function HistoryDialog({ pageId, kind, onClose, onRestore }: HistoryDialogProps) {
  const endpoints = documentsOf(kind);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ['revisions', pageId],
    queryFn: async () => (await endpoints.revisions(pageId)).revisions,
    staleTime: 0,
    gcTime: 0,
  });
  const revisions = data ?? [];
  const selected = revisions.find((r) => r.id === selectedId) ?? revisions[0];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t('History')}</DialogTitle>
          <DialogDescription>
            {t('Restoring puts a version into the draft. The live page changes when you publish.')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex h-[60vh] gap-4">
          <div className="w-64 shrink-0 overflow-y-auto border rounded-md">
            {isLoading && <p className="p-3 text-sm text-muted-foreground">{t('Loading...')}</p>}
            {error && <p className="p-3 text-sm text-destructive">{error.message}</p>}
            {data?.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t('No versions yet.')}</p>}
            {revisions.map((revision) => (
              <button
                key={revision.id}
                type="button"
                aria-pressed={revision.id === selected?.id}
                onClick={() => setSelectedId(revision.id)}
                className={cn(
                  'block w-full border-b px-3 py-2 text-left text-sm hover:bg-muted',
                  revision.id === selected?.id && 'bg-muted',
                )}
              >
                <span className="block font-medium">{new Date(revision.createdAt).toLocaleString(dateLocale)}</span>
                <span className="block text-xs text-muted-foreground">
                  {KIND_LABELS[revision.kind]} · {revision.createdByUsername ?? t('Deleted user')}
                </span>
              </button>
            ))}
          </div>

          {selected && (
            // No allow-scripts: page scripts do not run in the preview
            <iframe
              title={t('Preview of the selected version')}
              src={endpoints.previewUrl(pageId, selected.id)}
              sandbox="allow-same-origin"
              className="flex-1 rounded-md border bg-white"
            />
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('Close')}</Button>
          <Button disabled={!selected} onClick={() => selected && onRestore(selected.id)}>{t('Restore')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
