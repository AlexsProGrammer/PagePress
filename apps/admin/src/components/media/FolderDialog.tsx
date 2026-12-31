// PagePress v0.0.35 - 2026-12-30
// Creates, renames and deletes the folders of the library. Deleting a folder keeps its files

import { useState } from 'react';
import { api, type MediaFolder } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useRefreshMedia } from './useMediaData';
import { t } from '@/i18n';

interface FolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folders: MediaFolder[];
  canEdit: boolean;
  canDelete: boolean;
}

export function FolderDialog({ open, onOpenChange, folders, canEdit, canDelete }: FolderDialogProps) {
  const refresh = useRefreshMedia();
  const [newName, setNewName] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('The folder could not be changed'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('Folders')}</DialogTitle>
          <DialogDescription>{t('Folders group files. Deleting a folder keeps its files in the library.')}</DialogDescription>
        </DialogHeader>

        {canEdit && (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const name = newName.trim();
              if (!name) return;
              void run(async () => {
                await api.media.createFolder(name);
                setNewName('');
              });
            }}
          >
            <Input placeholder={t('New folder name')} value={newName} maxLength={100} onChange={(e) => setNewName(e.target.value)} />
            <Button type="submit" disabled={!newName.trim()}>{t('Add')}</Button>
          </form>
        )}

        <ul className="space-y-2 max-h-[50vh] overflow-y-auto">
          {folders.length === 0 && <li className="text-sm text-muted-foreground">{t('No folders yet')}</li>}
          {folders.map((folder) => {
            const value = names[folder.id] ?? folder.name;
            const changed = value.trim() !== '' && value.trim() !== folder.name;
            return (
              <li key={folder.id} className="flex items-center gap-2">
                <Input
                  aria-label={t('Name of {{name}}', { name: folder.name })}
                  value={value}
                  maxLength={100}
                  disabled={!canEdit}
                  onChange={(e) => setNames((current) => ({ ...current, [folder.id]: e.target.value }))}
                />
                <span className="text-xs text-muted-foreground whitespace-nowrap">{t('{{files}} files', { files: folder.files })}</span>
                {canEdit && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!changed}
                    onClick={() => void run(async () => {
                      await api.media.renameFolder(folder.id, value.trim());
                      setNames((current) => {
                        const next = { ...current };
                        delete next[folder.id];
                        return next;
                      });
                    })}
                  >
                    {t('Rename')}
                  </Button>
                )}
                {canDelete && (
                  <Button variant="ghost" size="sm" onClick={() => void run(() => api.media.deleteFolder(folder.id))}>
                    {t('Delete')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>

        {error && <p className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
