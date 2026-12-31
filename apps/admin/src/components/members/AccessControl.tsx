// "Who can see this" for a page, an entry or a file. It is saved as soon as it is chosen

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Access } from '@pagepress/types';
import { api, ApiError, usageFromError, type MediaUsage } from '@/api';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Label } from '@/components/ui/label';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';

interface AccessControlProps {
  value: Access | null;
  disabled?: boolean;
  /** `force` is set after the user accepted that places using a file stop showing it */
  save: (access: Access | null, force: boolean) => Promise<unknown>;
}

export function AccessControl({ value, disabled, save }: AccessControlProps) {
  const [access, setAccess] = useState(value);
  const [inUse, setInUse] = useState<{ access: Access | null; usage: MediaUsage[] } | null>(null);
  const groups = useQuery({ queryKey: ['access-groups'], queryFn: async () => (await api.access.groups()).groups });
  const change = useMutation({
    mutationFn: ({ next, force }: { next: Access | null; force: boolean }) => save(next, force),
    onSuccess: (_data, { next }) => {
      setAccess(next);
      setInUse(null);
      toast.success(t('Visibility saved'));
    },
    onError: (error, { next }) => {
      const usage = error instanceof ApiError && error.status === 409 ? usageFromError(error) : [];
      if (usage.length) setInUse({ access: next, usage });
      else toast.error(errorMessage(error, t('Could not save who can see this')));
    },
  });
  const choose = (next: Access | null) => change.mutate({ next, force: false });
  const busy = disabled || change.isPending;

  return (
    <div className="space-y-1">
      <Label htmlFor="who-can-see">{t('Who can see this')}</Label>
      <select
        id="who-can-see" className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        value={access?.who ?? 'everyone'} disabled={busy}
        onChange={(event) => {
          const who = event.target.value as Access['who'] | 'everyone';
          choose(who === 'everyone' ? null : { who, groups: [] });
        }}
      >
        <option value="everyone">{t('Everyone')}</option>
        <option value="members">{t('Logged-in members')}</option>
        <option value="groups">{t('Members of certain groups')}</option>
      </select>
      {access?.who === 'groups' && (
        <fieldset className="space-y-1">
          <legend className="sr-only">{t('Groups')}</legend>
          {groups.data?.map((group) => (
            <label key={group.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" disabled={busy} checked={access.groups.includes(group.id)}
                onChange={(event) => choose({
                  who: 'groups',
                  groups: event.target.checked ? [...access.groups, group.id] : access.groups.filter((id) => id !== group.id),
                })} />
              {group.name}
            </label>
          ))}
          {!access.groups.length && <p className="text-xs text-muted-foreground">{t('No group is chosen, so no member can see this.')}</p>}
          {groups.data?.length === 0 && <p className="text-xs text-muted-foreground">{t('Add groups under Members.')}</p>}
        </fieldset>
      )}
      <ConfirmDialog
        open={inUse !== null}
        onOpenChange={(open) => !open && setInUse(null)}
        title={t('This file is in use')}
        description={t('Its address changes, so {{value}} places that use it stop showing it until you choose it there again.', { value: inUse?.usage.length ?? 0 })}
        confirmLabel={t('Change anyway')}
        busy={change.isPending}
        onConfirm={() => inUse && change.mutate({ next: inUse.access, force: true })}
      />
    </div>
  );
}
