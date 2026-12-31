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
import { StarterOption, VariableFields } from '@/components/starters/Starters';
import { useStarters } from '@/components/starters/useStarters';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { slugFrom } from '@/lib/slug';
import { t } from '@/i18n';

export function NewPageDialog({ type, initialTitle, onClose }: { type: 'page'; initialTitle: string; onClose: () => void }) {
  const client = useQueryClient();
  const [title, setTitle] = useState(initialTitle);
  // Null until the address is changed by hand
  const [slug, setSlug] = useState<string | null>(null);
  const [starterId, setStarterId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const starters = useStarters('page');
  const starter = starters.data?.find((s) => s.id === starterId);
  const dirty = title !== initialTitle || slug !== null || starterId !== '';
  useUnsavedChanges(dirty);

  const create = useMutation({
    mutationFn: async () => {
      const contentJson = starterId ? (await api.starters.content(starterId, values)).content : undefined;
      return api.pages.create({ title: title.trim(), type, ...(slug ? { slug } : {}), ...(contentJson ? { contentJson } : {}) });
    },
    onSuccess: () => {
      toast.success(t('Page created'));
      void client.invalidateQueries({ queryKey: pageKeys.all });
      onClose();
    },
  });
  const close = () => {
    if (!create.isPending && (!dirty || window.confirm(UNSAVED_MESSAGE))) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('Create new {{type}}', { type })}</DialogTitle>
          <DialogDescription>{t('It starts as a draft. Everything else can be changed afterwards.')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim() && !create.isPending) create.mutate();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="new-title">{t('Title')}</Label>
            <Input id="new-title" value={title} maxLength={255} autoFocus onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-slug">{t('Address')}</Label>
            <Input id="new-slug" value={slug ?? slugFrom(title)} maxLength={255} onChange={(event) => setSlug(event.target.value)} />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">{t('Start with')}</legend>
            <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
              <StarterOption name="starter" value="" checked={starterId === ''} label={t('Empty page')} hint={t('Build it yourself')} onSelect={() => setStarterId('')} />
              {starters.data?.map((s) => (
                <StarterOption key={s.id} name="starter" value={s.id} checked={starterId === s.id} label={s.name} hint={s.description} previewId={s.id} onSelect={() => setStarterId(s.id)} />
              ))}
            </div>
            {starters.error && <p role="alert" className="text-xs text-destructive">{t('The starter layouts could not be loaded.')}</p>}
          </fieldset>
          <VariableFields starter={starter} values={values} onChange={setValues} />
          {create.error && <p role="alert" className="text-sm text-destructive">{errorMessage(create.error, t('Failed to create'))}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={create.isPending}>{t('Cancel')}</Button>
            <Button type="submit" disabled={!title.trim()} loading={create.isPending}>{t('Create')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
