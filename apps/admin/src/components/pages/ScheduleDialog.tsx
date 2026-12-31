// Publish a page later

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatWallTime, wallTimeIn } from '@pagepress/types';
import { api, type Page } from '@/api';
import { pageKeys } from '@/api/pages';
import { entryKeys } from '@/api/entries';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';

export function ScheduleDialog({ page, timeZone, onClose }: { page: Page; timeZone: string; onClose: () => void }) {
  const client = useQueryClient();
  const [at, setAt] = useState(() => (page.scheduledAt ? formatWallTime(wallTimeIn(new Date(page.scheduledAt), timeZone)) : ''));

  const save = useMutation({
    mutationFn: (value: string | null) => (page.entry ? api.entries : api.pages).schedule(page.id, value),
    onSuccess: ({ scheduledAt }) => {
      toast.success(scheduledAt ? t('Scheduled') : t('Schedule removed'));
      void client.invalidateQueries({ queryKey: pageKeys.all });
      void client.invalidateQueries({ queryKey: entryKeys.all });
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, t('Could not schedule'))),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={(event) => { event.preventDefault(); save.mutate(at); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('Schedule "{{title}}"', { title: page.title })}</DialogTitle>
            <DialogDescription>
              {t('The page goes live at this time, with the changes it has then. Time zone: {{timeZone}}', { timeZone })}
            </DialogDescription>
          </DialogHeader>
          <div>
            <label htmlFor="schedule-at" className="mb-1 block text-sm font-medium">{t('Publish at')}</label>
            <Input id="schedule-at" type="datetime-local" value={at} onChange={(event) => setAt(event.target.value)} required />
          </div>
          <DialogFooter>
            {page.scheduledAt && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => save.mutate(null)}>{t('Remove schedule')}</Button>
            )}
            <Button type="submit" loading={save.isPending}>{t('Schedule')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
