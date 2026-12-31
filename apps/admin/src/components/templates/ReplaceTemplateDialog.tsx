// PagePress v0.0.43 - 2026-12-31
// A template in use is only moved to the trash once another one takes its place

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Page } from '@/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function ReplaceTemplateDialog({ template, busy, onClose, onConfirm }: {
  template: Page;
  busy: boolean;
  onClose: () => void;
  onConfirm: (replacementId: string) => void;
}) {
  const [chosen, setChosen] = useState('');
  const { data } = useQuery({ queryKey: ['templates', 'choices'], queryFn: () => api.templates.list({ limit: 100 }) });
  // The same kind, or one that has no fixed place yet
  const choices = data?.templates.filter((t) => t.id !== template.id && (t.templateType === template.templateType || t.templateType === 'custom')) ?? [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>&quot;{template.title}&quot; is in use</DialogTitle>
          <DialogDescription>Choose the template that takes its place. A header, footer or 404 page of the whole site needs a published one.</DialogDescription>
        </DialogHeader>
        {data && choices.length === 0 ? (
          <p className="text-sm">There is no other template for this. Create and publish one first.</p>
        ) : (
          <Select value={chosen} onValueChange={setChosen}>
            <SelectTrigger aria-label="Replacement template"><SelectValue placeholder="Choose a template" /></SelectTrigger>
            <SelectContent>
              {choices.map((t) => <SelectItem key={t.id} value={t.id}>{t.title}{t.published ? '' : ' (not published)'}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={!chosen} loading={busy} onClick={() => onConfirm(chosen)}>Replace and move to trash</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
