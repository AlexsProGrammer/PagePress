// PagePress v0.0.43 - 2026-12-31
// A new page needs a title. The address is created from it and can be changed

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api';
import { pageKeys } from '@/api/pages';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { slugFrom } from '@/lib/slug';

export function NewPageDialog({ type, initialTitle, onClose }: { type: 'page' | 'post'; initialTitle: string; onClose: () => void }) {
  const client = useQueryClient();
  const [title, setTitle] = useState(initialTitle);
  // Null until the address is changed by hand
  const [slug, setSlug] = useState<string | null>(null);
  const dirty = title !== initialTitle || slug !== null;
  useUnsavedChanges(dirty);

  const create = useMutation({
    mutationFn: () => api.pages.create({ title: title.trim(), type, ...(slug ? { slug } : {}) }),
    onSuccess: () => {
      toast.success(type === 'post' ? 'Post created' : 'Page created');
      void client.invalidateQueries({ queryKey: pageKeys.all });
      onClose();
    },
  });
  const close = () => {
    if (!create.isPending && (!dirty || window.confirm(UNSAVED_MESSAGE))) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create new {type}</DialogTitle>
          <DialogDescription>It starts as a draft. Everything else can be changed afterwards.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim() && !create.isPending) create.mutate();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="new-title">Title</Label>
            <Input id="new-title" value={title} maxLength={255} autoFocus onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-slug">Address</Label>
            <Input id="new-slug" value={slug ?? slugFrom(title)} maxLength={255} onChange={(event) => setSlug(event.target.value)} />
          </div>
          {create.error && <p role="alert" className="text-sm text-destructive">{errorMessage(create.error, 'Failed to create')}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={create.isPending}>Cancel</Button>
            <Button type="submit" disabled={!title.trim()} loading={create.isPending}>Create</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
