// The sections that come with PagePress, in the Templates panel

import { useState } from 'react';
import { useEditor } from '@craftjs/core';
import { toast } from 'sonner';
import type { StarterSummary } from '@pagepress/types';
import { api } from '@/api';
import { StarterPreview, VariableFields } from '@/components/starters/Starters';
import { useStarters } from '@/components/starters/useStarters';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { insertAfterSelection, templateTree } from '../../utils/nodeTree';
import { t } from '@/i18n';

export function StarterSections({ search }: { search: string }) {
  const { actions, query } = useEditor();
  const { data, error } = useStarters('section');
  const [asking, setAsking] = useState<StarterSummary | null>(null);
  // Kept, so that the next section does not ask again for the same
  const [values, setValues] = useState<Record<string, string>>({});
  const shown = data?.filter((s) => `${s.name} ${s.description} ${s.category}`.toLowerCase().includes(search.trim().toLowerCase()));

  const insert = async (starter: StarterSummary) => {
    setAsking(null);
    try {
      const { content } = await api.starters.content(starter.id, values);
      actions.selectNode(insertAfterSelection(query, actions, templateTree(content)));
      toast.success(t('Inserted "{{name}}"', { name: starter.name }));
    } catch (err) {
      toast.error(t('Failed to insert the section'), { description: err instanceof Error ? err.message : undefined });
    }
  };

  return (
    <section aria-label={t('Starter sections')} className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-medium">{t('Starter sections')}</h3>
      {error && <p role="alert" className="text-xs text-destructive">{t('The starter sections could not be loaded.')}</p>}
      {shown?.map((starter) => (
        <button
          key={starter.id}
          type="button"
          onClick={() => (starter.variables.length ? setAsking(starter) : void insert(starter))}
          className="flex w-full flex-col gap-1 rounded-lg border bg-card p-2 text-left hover:bg-accent"
        >
          <StarterPreview id={starter.id} name={starter.name} />
          <span className="text-sm font-medium">{starter.name}</span>
          <span className="text-xs text-muted-foreground">{starter.description}</span>
        </button>
      ))}
      {asking && (
        <Dialog open onOpenChange={(open) => !open && setAsking(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('Insert {{name}}', { name: asking.name })}</DialogTitle>
              <DialogDescription>{t('What should the texts say? Empty fields get an example.')}</DialogDescription>
            </DialogHeader>
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void insert(asking); }}>
              <VariableFields starter={asking} values={values} onChange={setValues} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAsking(null)}>{t('Cancel')}</Button>
                <Button type="submit">{t('Insert')}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
