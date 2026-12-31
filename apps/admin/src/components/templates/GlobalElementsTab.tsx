// PagePress v0.0.32 - 2026-12-30
// The list of global elements under Templates

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useCan } from '@/hooks/useCan';
import { api, type GlobalElementSummary } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { t } from '@/i18n';
import { LanguageBadge, TranslationsButton } from '@/components/Translations';

export function GlobalElementsTab() {
  const canEdit = useCan('pages.read', 'templates.update');
  const canRename = useCan('templates.update');
  const canDelete = useCan('templates.delete');
  const navigate = useNavigate();
  const [renaming, setRenaming] = useState<GlobalElementSummary | null>(null);
  const [deleting, setDeleting] = useState<GlobalElementSummary | null>(null);

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['global-elements'],
    queryFn: async () => (await api.globalElements.list()).globalElements,
    refetchOnMount: 'always',
  });
  const elements = data ?? [];

  if (error) {
    return (
      <div role="alert" className="space-y-2 py-8 text-center">
        <p className="text-destructive">{error.message}</p>
        <Button variant="outline" onClick={() => void refetch()}>{t('Try again')}</Button>
      </div>
    );
  }
  if (isLoading) return <p className="py-8 text-center text-muted-foreground">{t('Loading...')}</p>;
  if (elements.length === 0) {
    return (
      <p className="py-8 text-center text-muted-foreground">
        {t('No global elements yet. In the builder, right-click an element and select "Make Global".')}
      </p>
    );
  }

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Name')}</TableHead>
            <TableHead>{t('Used')}</TableHead>
            <TableHead className="text-right">{t('Actions')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {elements.map((element) => (
            <TableRow key={element.id}>
              <TableCell>
                <span className="font-medium">{element.name}</span>
                <LanguageBadge locale={element.locale} />
                {element.hasDraft && <Badge variant="outline" className="ml-2">{t('Unpublished changes')}</Badge>}
                {element.leftover && (
                  <span className="block text-xs text-muted-foreground">
                    {t('Left over from an earlier version, without content. Deleting it changes no page.')}
                  </span>
                )}
              </TableCell>
              <TableCell>{element.uses}</TableCell>
              <TableCell className="space-x-2 text-right">
                {canEdit && !element.leftover && (
                  <Button size="sm" variant="outline" onClick={() => navigate(`/global-elements/${element.id}/edit`)}>
                    {t('Edit')}
                  </Button>
                )}
                <TranslationsButton kind="element" id={element.id} title={element.name} size="sm"
                  onOpen={canEdit ? (id) => navigate(`/global-elements/${id}/edit`) : undefined} />
                {canRename && (
                  <Button size="sm" variant="outline" onClick={() => setRenaming(element)}>{t('Rename')}</Button>
                )}
                {canDelete && (
                  <Button size="sm" variant="destructive" onClick={() => setDeleting(element)}>{t('Delete')}</Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {renaming && (
        <RenameDialog element={renaming} onClose={() => setRenaming(null)} onDone={() => void refetch()} />
      )}
      {deleting && (
        <DeleteDialog element={deleting} onClose={() => setDeleting(null)} onDone={() => void refetch()} />
      )}
    </>
  );
}

interface DialogProps {
  element: GlobalElementSummary;
  onClose: () => void;
  onDone: () => void;
}

function RenameDialog({ element, onClose, onDone }: DialogProps) {
  const [name, setName] = useState(element.name);
  const [busy, setBusy] = useState(false);

  const rename = async () => {
    setBusy(true);
    try {
      await api.globalElements.rename(element.id, name.trim());
      toast.success(t('Renamed'));
      onDone();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Failed to rename'));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Rename global element')}</DialogTitle>
          <DialogDescription>{t('The name is only shown in the admin.')}</DialogDescription>
        </DialogHeader>
        <Input aria-label={t('Name')} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('Cancel')}</Button>
          <Button disabled={!name.trim()} loading={busy} onClick={() => void rename()}>{t('Rename')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shows where the element is used, and offers to detach it there first */
function DeleteDialog({ element, onClose, onDone }: DialogProps) {
  const [busy, setBusy] = useState(false);
  const { data: uses, error } = useQuery({
    queryKey: ['global-element-uses', element.id],
    queryFn: () => api.globalElements.uses(element.id),
    gcTime: 0,
  });
  const used = !!uses && uses.pages.length + uses.globalElements.length > 0;

  const remove = async () => {
    setBusy(true);
    try {
      await api.globalElements.delete(element.id, used);
      toast.success(t('Deleted "{{name}}"', { name: element.name }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('Failed to delete'));
      setBusy(false);
    }
    onDone();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Delete "{{name}}"?', { name: element.name })}</DialogTitle>
          <DialogDescription>
            {!uses ? t('Looking for pages that use it...')
              : !used ? t('No page uses it. This cannot be undone.')
                : element.leftover
                  ? t('These pages carry its mark. The mark is removed, their content stays as it is.')
                  : t('It is used here. Each of these gets its own copy of the published content, which ')
                    + 'changes pages that are live. Unpublished changes of the element are lost.'}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
        {used && (
          <ul className="max-h-48 list-disc overflow-auto pl-5 text-sm">
            {uses.pages.map((page) => (
              <li key={page.id}>
                <Link className="underline" to={page.entry ? `/entries/${page.id}/edit` : `/pages/${page.id}/edit`}>{page.title}</Link>
                {page.type === 'template' && t(' (template)')}
              </li>
            ))}
            {uses.globalElements.map((other) => <li key={other.id}>{t('{{name}} (global element)', { name: other.name })}</li>)}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="destructive" disabled={!uses} loading={busy} onClick={() => void remove()}>
            {used ? t('Detach everywhere and delete') : t('Delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
