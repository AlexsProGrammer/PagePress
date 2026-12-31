// PagePress v0.0.43 - 2026-12-31
// What was moved to the trash: restore it, or delete it for good

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { TRASH_DAYS, type TakenAddress, type TrashItem, type TrashRef } from '@pagepress/types';
import { api, ApiError } from '@/api';
import { useTrash } from '@/api/trash';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { DataTable } from '@/components/admin/DataTable';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { errorMessage, relativeTime } from '@/lib/format';

const KINDS: Record<TrashItem['kind'], string> = { page: 'Page', entry: 'Entry', template: 'Template', sectionTemplate: 'Section template' };

const toRef = ({ id, kind }: TrashItem): TrashRef => ({ id, kind });

export function TrashPage() {
  const client = useQueryClient();
  const query = useTrash();
  const items = query.data?.items ?? [];
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selected = items.filter((item) => picked.has(item.id));
  const [purging, setPurging] = useState<TrashItem[] | null>(null);
  // A restore that needs new addresses
  const [clash, setClash] = useState<{ refs: TrashRef[]; taken: TakenAddress[] } | null>(null);

  const restore = useMutation({
    mutationFn: (refs: TrashRef[]) => api.trash.restore(refs),
    onSuccess: ({ restored }) => {
      toast.success(`Restored ${restored} item${restored === 1 ? '' : 's'}`);
      setPicked(new Set());
      setClash(null);
      void client.invalidateQueries();
    },
    onError: (error, refs) => {
      const taken = error instanceof ApiError ? (error.data?.details as { taken?: TakenAddress[] } | undefined)?.taken : undefined;
      if (taken) setClash({ refs, taken });
      else toast.error(errorMessage(error, 'Could not restore'));
    },
  });

  const purge = useMutation({
    mutationFn: (refs: TrashRef[]) => api.trash.purge(refs),
    onSuccess: () => {
      toast.success('Deleted for good');
      setPicked(new Set());
      setPurging(null);
    },
    onError: (error) => toast.error(errorMessage(error, 'Could not delete')),
    onSettled: () => client.invalidateQueries({ queryKey: ['trash'] }),
  });
  const busy = restore.isPending || purge.isPending;

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Trash" description={`Deleted items are kept for ${TRASH_DAYS} days, then deleted for good.`} />

      {selected.length > 0 && (
        <div role="toolbar" aria-label="Selected" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="px-2 text-sm font-medium">{selected.length} selected</span>
          <Button size="sm" variant="outline" loading={restore.isPending} disabled={busy} onClick={() => restore.mutate(selected.map(toRef))}>Restore</Button>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => setPurging(selected)}>Delete for good</Button>
        </div>
      )}

      {query.error && <ErrorState message={errorMessage(query.error, 'Failed to load the trash')} onRetry={() => void query.refetch()} />}

      <Card>
        <CardContent className="pt-6">
          <DataTable
            rows={items}
            rowKey={(item) => item.id}
            loading={query.isPending}
            empty="The trash is empty."
            columns={[
              {
                id: 'select',
                label: 'Select',
                cell: (item) => (
                  <input type="checkbox" className="h-4 w-4" aria-label={`Select ${item.title}`} checked={picked.has(item.id)} onChange={() => toggle(item.id)} />
                ),
              },
              { id: 'title', header: 'Title', className: 'whitespace-normal font-medium', cell: (item) => item.title },
              { id: 'kind', header: 'Kind', cell: (item) => <Badge variant="outline">{item.typeName ?? KINDS[item.kind]}</Badge> },
              { id: 'deleted', header: 'Deleted', className: 'hidden md:table-cell text-muted-foreground', cell: (item) => relativeTime(item.deletedAt) },
              {
                id: 'actions',
                label: 'Actions',
                cell: (item) => (
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" disabled={busy} aria-label={`Restore ${item.title}`} onClick={() => restore.mutate([toRef(item)])}>Restore</Button>
                    <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} aria-label={`Delete ${item.title} for good`} onClick={() => setPurging([item])}>Delete</Button>
                  </div>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>

      <ConfirmDialog
        open={purging !== null}
        onOpenChange={(open) => !open && setPurging(null)}
        title="Delete for good?"
        description={`${purging?.length === 1 ? `"${purging[0]!.title}"` : `${purging?.length} items`} cannot be brought back afterwards.`}
        confirmLabel="Delete for good"
        busy={purge.isPending}
        onConfirm={() => purging && purge.mutate(purging.map(toRef))}
      />

      {clash && (
        <NewAddressDialog
          taken={clash.taken}
          busy={restore.isPending}
          onClose={() => setClash(null)}
          onConfirm={(slugs) => restore.mutate(clash.refs.map((ref) => (slugs[ref.id] ? { ...ref, slug: slugs[ref.id] } : ref)))}
        />
      )}
    </div>
  );
}

function NewAddressDialog({ taken, busy, onClose, onConfirm }: {
  taken: TakenAddress[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (slugs: Record<string, string>) => void;
}) {
  const [slugs, setSlugs] = useState<Record<string, string>>(() => Object.fromEntries(taken.map((t) => [t.id, t.suggestion])));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose a new address</DialogTitle>
          <DialogDescription>These addresses have been taken in the meantime.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) onConfirm(slugs);
          }}
        >
          {taken.map((item) => (
            <label key={item.id} className="block space-y-1 text-sm">
              <span>{item.title} (was {item.slug})</span>
              <Input value={slugs[item.id]} required onChange={(event) => setSlugs({ ...slugs, [item.id]: event.target.value })} />
            </label>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Restore</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
