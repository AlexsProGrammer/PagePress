// Removing a plugin. Its data stays, unless the person asks to delete it too

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { pluginsApi, type InstalledPlugin } from '@/api/plugins';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';

export function RemoveDialog({ plugin, onClose, onRemoved }: {
  plugin: InstalledPlugin;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const data = useQuery({ queryKey: ['plugins', plugin.id, 'data'], queryFn: () => pluginsApi.data(plugin.id), gcTime: 0 });
  const [deleteData, setDeleteData] = useState(false);
  const [busy, setBusy] = useState(false);

  const tables = data.data?.tables.length ?? 0;
  const what = [
    tables > 0 && `${tables} ${tables === 1 ? 'table' : 'tables'}`,
    data.data?.hasSettings && 'the settings',
  ].filter(Boolean).join(' and ');

  const remove = async () => {
    setBusy(true);
    try {
      await pluginsApi.remove(plugin.id, deleteData);
      toast.success(t('Removed "{{name}}"', { name: plugin.name }));
      onRemoved();
    } catch (error) {
      toast.error(errorMessage(error, t('The plugin could not be removed')));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t('Remove "{{name}}"?', { name: plugin.name })}
      description={(
        <span className="space-y-3">
          <span className="block">{t('The files of the plugin are deleted. Pages keep its blocks.')}</span>
          {what && (
            <label className="flex items-start gap-2 text-foreground">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={deleteData} onChange={(event) => setDeleteData(event.target.checked)} />
              <span>{t('Also delete {{what}}? This cannot be undone.', { what })}</span>
            </label>
          )}
        </span>
      )}
      confirmLabel={t('Remove')}
      busy={busy || data.isPending}
      onConfirm={() => void remove()}
    />
  );
}
