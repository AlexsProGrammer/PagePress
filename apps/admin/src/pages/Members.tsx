// Visitor accounts: list, invite, approve, block, groups, export and delete

import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MEMBER_STATUSES, type MemberStatus, type MemberView } from '@pagepress/types';
import { api } from '@/api';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { MemberSettingsCard } from '@/components/members/MemberSettingsCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useCan } from '@/hooks/useCan';
import { useDebounced } from '@/hooks/useDebounced';
import { errorMessage } from '@/lib/format';
import { t, dateLocale } from '@/i18n';

const STATUS: Record<MemberStatus, string> = {
  pending_email: t('Email not confirmed'), pending_approval: t('Waiting for approval'), active: t('Active'), blocked: t('Blocked'),
};

type Group = { id: string; name: string };

function GroupChoice({ groups, chosen, onChange }: { groups: Group[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{t('Groups')}</legend>
      {!groups.length && <p className="text-sm text-muted-foreground">{t('There are no groups yet.')}</p>}
      {groups.map((group) => (
        <label key={group.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={chosen.includes(group.id)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, group.id] : chosen.filter((id) => id !== group.id))} />
          {group.name}
        </label>
      ))}
    </fieldset>
  );
}

export function MembersPage() {
  const canManage = useCan('members.manage');
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<MemberStatus | ''>('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search, 300);
  const members = useQuery({
    queryKey: ['members', term, status, page],
    queryFn: () => api.members.list({ search: term, status: status || undefined, page }),
    placeholderData: keepPreviousData,
  });
  const groups = useQuery({ queryKey: ['member-groups'], queryFn: async () => (await api.members.groups()).groups });

  const [invite, setInvite] = useState<{ email: string; groups: string[] } | null>(null);
  const [editing, setEditing] = useState<{ member: MemberView; groups: string[] } | null>(null);
  const [toDelete, setToDelete] = useState<MemberView | null>(null);
  const [everything, setEverything] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupToDelete, setGroupToDelete] = useState<Group | null>(null);

  const action = useMutation({
    mutationFn: async ({ run }: { run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: (_data, { done }) => {
      toast.success(done);
      setInvite(null);
      setEditing(null);
      setToDelete(null);
      setGroupToDelete(null);
      void client.invalidateQueries({ queryKey: ['members'] });
      void client.invalidateQueries({ queryKey: ['member-groups'] });
      void client.invalidateQueries({ queryKey: ['access-groups'] });
    },
    onError: (error) => toast.error(errorMessage(error, t('The action failed'))),
  });

  const download = (member: MemberView) => action.mutate({
    done: t('Export downloaded'),
    run: async () => {
      const data = await api.members.export(member.id);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      link.download = `member-${member.id}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    },
  });
  const groupNames = (ids: string[]) => groups.data?.filter((group) => ids.includes(group.id)).map((group) => group.name).join(', ');

  return (
    <div className="space-y-6">
      <PageHeader title={t('Members')} description={t('Accounts of visitors. A member can never open this admin.')}>
        {canManage && <Button onClick={() => setInvite({ email: '', groups: [] })}>{t('Invite member')}</Button>}
      </PageHeader>

      {members.error && <ErrorState message={errorMessage(members.error, t('Failed to load the members'))} onRetry={() => void members.refetch()} />}

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap gap-2">
            <Input aria-label={t('Search members')} placeholder={t('Search name or email')} className="w-64" value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            <select aria-label={t('Status')} className="h-9 rounded-md border bg-background px-2 text-sm" value={status}
              onChange={(e) => { setStatus(e.target.value as MemberStatus | ''); setPage(1); }}>
              <option value="">{t('Every status')}</option>
              {MEMBER_STATUSES.map((one) => <option key={one} value={one}>{STATUS[one]}</option>)}
            </select>
          </div>
          {members.isPending ? (
            <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
          ) : !members.data?.members.length ? (
            <p className="text-sm text-muted-foreground">{t('No members found.')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Name')}</TableHead>
                  <TableHead>{t('Email')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                  <TableHead>{t('Groups')}</TableHead>
                  <TableHead>{t('Last login')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.data.members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell>{member.name}</TableCell>
                    <TableCell className="break-all">{member.email}</TableCell>
                    <TableCell><Badge variant={member.status === 'active' ? 'default' : 'secondary'}>{STATUS[member.status]}</Badge></TableCell>
                    <TableCell>{groupNames(member.groups)}</TableCell>
                    <TableCell>{member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString(dateLocale) : t('Never')}</TableCell>
                    <TableCell>
                      {canManage && (
                        <div className="flex flex-wrap justify-end gap-1">
                          {member.status !== 'active' && (
                            <Button variant="outline" size="sm" onClick={() => action.mutate({ done: t('Member activated'), run: () => api.members.update(member.id, { status: 'active' }) })}>
                              {member.status === 'blocked' ? t('Unblock') : t('Approve')}
                            </Button>
                          )}
                          {member.status !== 'blocked' && (
                            <Button variant="ghost" size="sm" onClick={() => action.mutate({ done: t('Member blocked'), run: () => api.members.update(member.id, { status: 'blocked' }) })}>
                              {t('Block')}
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => setEditing({ member, groups: member.groups })}>{t('Groups')}</Button>
                          <Button variant="ghost" size="sm" onClick={() => download(member)}>{t('Export data')}</Button>
                          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { setEverything(false); setToDelete(member); }}>{t('Delete')}</Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {(members.data?.totalPages ?? 0) > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous')}</Button>
              {t('Page {{page}} of {{totalPages}}', { page, totalPages: members.data!.totalPages })}
              <Button variant="outline" size="sm" disabled={page >= members.data!.totalPages} onClick={() => setPage(page + 1)}>{t('Next')}</Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('Groups')}</CardTitle>
          <CardDescription>{t('Protected content and rules of content types can be limited to a group.')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {groups.error && <ErrorState message={errorMessage(groups.error, t('Failed to load the groups'))} onRetry={() => void groups.refetch()} />}
          <ul className="space-y-1">
            {groups.data?.map((group) => (
              <li key={group.id} className="flex items-center gap-2 text-sm">
                <span>{group.name}</span>
                <span className="text-muted-foreground">{t('{{members}} members', { members: group.members })}</span>
                {canManage && <Button variant="ghost" size="sm" onClick={() => setGroupToDelete(group)}>{t('Delete group')}</Button>}
              </li>
            ))}
          </ul>
          {canManage && (
            <form className="flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              action.mutate({ done: t('Group added'), run: async () => { await api.members.createGroup(groupName); setGroupName(''); } });
            }}>
              <Input aria-label={t('New group name')} placeholder={t('New group')} className="w-64" value={groupName} maxLength={60} required onChange={(e) => setGroupName(e.target.value)} />
              <Button type="submit" variant="outline">{t('Add group')}</Button>
            </form>
          )}
        </CardContent>
      </Card>

      <MemberSettingsCard canManage={canManage} />

      <Dialog open={invite !== null} onOpenChange={(open) => !open && setInvite(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Invite member')}</DialogTitle>
            <DialogDescription>{t('They get an email with a link to choose a password.')}</DialogDescription>
          </DialogHeader>
          {invite && (
            <form className="space-y-4" onSubmit={(event) => {
              event.preventDefault();
              action.mutate({ done: t('Invitation sent'), run: () => api.members.invite(invite.email, invite.groups) });
            }}>
              <div className="space-y-1">
                <Label htmlFor="invite-email">{t('Email')}</Label>
                <Input id="invite-email" type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
              </div>
              <GroupChoice groups={groups.data ?? []} chosen={invite.groups} onChange={(ids) => setInvite({ ...invite, groups: ids })} />
              <DialogFooter><Button type="submit" loading={action.isPending}>{t('Send invitation')}</Button></DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Groups of')}{' '}{editing?.member.name}</DialogTitle>
            <DialogDescription>{t('What the member may see and do changes at once.')}</DialogDescription>
          </DialogHeader>
          {editing && (
            <form className="space-y-4" onSubmit={(event) => {
              event.preventDefault();
              action.mutate({ done: t('Groups saved'), run: () => api.members.update(editing.member.id, { groups: editing.groups }) });
            }}>
              <GroupChoice groups={groups.data ?? []} chosen={editing.groups} onChange={(ids) => setEditing({ ...editing, groups: ids })} />
              <DialogFooter><Button type="submit" loading={action.isPending}>{t('Save')}</Button></DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('Delete this member?')}
        description={(
          <>
            {t('The account of')}{' '}{toDelete?.email}{' '}{t('is removed for good.')}
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" checked={everything} onChange={(e) => setEverything(e.target.checked)} />
              {t('Also move the entries they made to the trash')}
            </label>
          </>
        )}
        confirmLabel={t('Delete member')}
        busy={action.isPending}
        onConfirm={() => toDelete && action.mutate({ done: t('Member deleted'), run: () => api.members.delete(toDelete.id, everything) })}
      />
      <ConfirmDialog
        open={groupToDelete !== null}
        onOpenChange={(open) => !open && setGroupToDelete(null)}
        title={t('Delete this group?')}
        description={t('Content limited to {{value}} stays protected, and this group can no longer open it.', { value: groupToDelete?.name ?? '' })}
        confirmLabel={t('Delete group')}
        busy={action.isPending}
        onConfirm={() => groupToDelete && action.mutate({ done: t('Group deleted'), run: () => api.members.deleteGroup(groupToDelete.id) })}
      />
    </div>
  );
}
