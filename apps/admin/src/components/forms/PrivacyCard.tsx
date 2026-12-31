// Privacy requests: find, save and delete everything one email address sent

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/api';
import { formKeys } from '@/api/forms';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useCan } from '@/hooks/useCan';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';

/** The messages as a file to hand to the person who asked */
function save(name: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

export function PrivacyCard() {
  const canDelete = useCan('forms.delete');
  const client = useQueryClient();
  const [email, setEmail] = useState('');
  const [confirm, setConfirm] = useState(false);
  const find = useMutation({
    mutationFn: (address: string) => api.forms.privacySearch(address),
    onError: (error) => toast.error(errorMessage(error, t('That did not work'))),
  });
  const forget = useMutation({
    mutationFn: (address: string) => api.forms.privacyDelete(address),
    onSuccess: async ({ deleted }) => {
      toast.success(t('{{deleted}} message{{value}} deleted', { deleted: deleted, value: deleted === 1 ? '' : 's' }));
      setConfirm(false);
      find.reset();
      await client.invalidateQueries({ queryKey: formKeys.all });
    },
    onError: (error) => toast.error(errorMessage(error, t('That did not work'))),
  });
  const found = find.data?.submissions;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Privacy requests')}</CardTitle>
        <CardDescription>{t('All messages of one email address, to export or to delete')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); find.mutate(email); }}>
          <Input type="email" required className="max-w-72" aria-label={t('Email address of the person')} value={email}
            onChange={(event) => { setEmail(event.target.value); find.reset(); }} />
          <Button type="submit" variant="outline" loading={find.isPending}>{t('Find')}</Button>
        </form>
        {found && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm">{t('{{count}} message', { count: found.length })}{found.length === 1 ? '' : 's'}{' '}{t('found')}</p>
            {found.length > 0 && (
              <Button size="sm" variant="outline" onClick={() => save('messages.json', found)}>{t('Export')}</Button>
            )}
            {found.length > 0 && canDelete && <Button size="sm" variant="destructive" onClick={() => setConfirm(true)}>{t('Delete all')}</Button>}
          </div>
        )}
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title={t('Delete everything of this address?')}
          description={t('All messages and files of {{email}}, and the log of emails to it, are removed for good.', { email: email })}
          confirmLabel={t('Delete all')}
          busy={forget.isPending}
          onConfirm={() => forget.mutate(email)}
        />
      </CardContent>
    </Card>
  );
}
