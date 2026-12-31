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

const STATUS: Record<MemberStatus, string> = {
  pending_email: 'Email not confirmed', pending_approval: 'Waiting for approval', active: 'Active', blocked: 'Blocked',
};

type Group = { id: string; name: string };

function GroupChoice({ groups, chosen, onChange }: { groups: Group[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">Groups</legend>
      {!groups.length && <p className="text-sm text-muted-foreground">There are no groups yet.</p>}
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
    onError: (error) => toast.error(errorMessage(error, 'The action failed')),
  });

  const download = (member: MemberView) => action.mutate({
    done: 'Export downloaded',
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
      <PageHeader title="Members" description="Accounts of visitors. A member can never open this admin.">
        {canManage && <Button onClick={() => setInvite({ email: '', groups: [] })}>Invite member</Button>}
      </PageHeader>

      {members.error && <ErrorState message={errorMessage(members.error, 'Failed to load the members')} onRetry={() => void members.refetch()} />}

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Search members" placeholder="Search name or email" className="w-64" value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            <select aria-label="Status" className="h-9 rounded-md border bg-background px-2 text-sm" value={status}
              onChange={(e) => { setStatus(e.target.value as MemberStatus | ''); setPage(1); }}>
              <option value="">Every status</option>
              {MEMBER_STATUSES.map((one) => <option key={one} value={one}>{STATUS[one]}</option>)}
            </select>
          </div>
          {members.isPending ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : !members.data?.members.length ? (
            <p className="text-sm text-muted-foreground">No members found.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Groups</TableHead>
                  <TableHead>Last login</TableHead>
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
                    <TableCell>{member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString() : 'Never'}</TableCell>
                    <TableCell>
                      {canManage && (
                        <div className="flex flex-wrap justify-end gap-1">
                          {member.status !== 'active' && (
                            <Button variant="outline" size="sm" onClick={() => action.mutate({ done: 'Member activated', run: () => api.members.update(member.id, { status: 'active' }) })}>
                              {member.status === 'blocked' ? 'Unblock' : 'Approve'}
                            </Button>
                          )}
                          {member.status !== 'blocked' && (
                            <Button variant="ghost" size="sm" onClick={() => action.mutate({ done: 'Member blocked', run: () => api.members.update(member.id, { status: 'blocked' }) })}>
                              Block
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" onClick={() => setEditing({ member, groups: member.groups })}>Groups</Button>
                          <Button variant="ghost" size="sm" onClick={() => download(member)}>Export data</Button>
                          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { setEverything(false); setToDelete(member); }}>Delete</Button>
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
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              Page {page} of {members.data!.totalPages}
              <Button variant="outline" size="sm" disabled={page >= members.data!.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Groups</CardTitle>
          <CardDescription>Protected content and rules of content types can be limited to a group.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {groups.error && <ErrorState message={errorMessage(groups.error, 'Failed to load the groups')} onRetry={() => void groups.refetch()} />}
          <ul className="space-y-1">
            {groups.data?.map((group) => (
              <li key={group.id} className="flex items-center gap-2 text-sm">
                <span>{group.name}</span>
                <span className="text-muted-foreground">{group.members} members</span>
                {canManage && <Button variant="ghost" size="sm" onClick={() => setGroupToDelete(group)}>Delete group</Button>}
              </li>
            ))}
          </ul>
          {canManage && (
            <form className="flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              action.mutate({ done: 'Group added', run: async () => { await api.members.createGroup(groupName); setGroupName(''); } });
            }}>
              <Input aria-label="New group name" placeholder="New group" className="w-64" value={groupName} maxLength={60} required onChange={(e) => setGroupName(e.target.value)} />
              <Button type="submit" variant="outline">Add group</Button>
            </form>
          )}
        </CardContent>
      </Card>

      <MemberSettingsCard canManage={canManage} />

      <Dialog open={invite !== null} onOpenChange={(open) => !open && setInvite(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite member</DialogTitle>
            <DialogDescription>They get an email with a link to choose a password.</DialogDescription>
          </DialogHeader>
          {invite && (
            <form className="space-y-4" onSubmit={(event) => {
              event.preventDefault();
              action.mutate({ done: 'Invitation sent', run: () => api.members.invite(invite.email, invite.groups) });
            }}>
              <div className="space-y-1">
                <Label htmlFor="invite-email">Email</Label>
                <Input id="invite-email" type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
              </div>
              <GroupChoice groups={groups.data ?? []} chosen={invite.groups} onChange={(ids) => setInvite({ ...invite, groups: ids })} />
              <DialogFooter><Button type="submit" loading={action.isPending}>Send invitation</Button></DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Groups of {editing?.member.name}</DialogTitle>
            <DialogDescription>What the member may see and do changes at once.</DialogDescription>
          </DialogHeader>
          {editing && (
            <form className="space-y-4" onSubmit={(event) => {
              event.preventDefault();
              action.mutate({ done: 'Groups saved', run: () => api.members.update(editing.member.id, { groups: editing.groups }) });
            }}>
              <GroupChoice groups={groups.data ?? []} chosen={editing.groups} onChange={(ids) => setEditing({ ...editing, groups: ids })} />
              <DialogFooter><Button type="submit" loading={action.isPending}>Save</Button></DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Delete this member?"
        description={(
          <>
            The account of {toDelete?.email} is removed for good.
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" checked={everything} onChange={(e) => setEverything(e.target.checked)} />
              Also move the entries they made to the trash
            </label>
          </>
        )}
        confirmLabel="Delete member"
        busy={action.isPending}
        onConfirm={() => toDelete && action.mutate({ done: 'Member deleted', run: () => api.members.delete(toDelete.id, everything) })}
      />
      <ConfirmDialog
        open={groupToDelete !== null}
        onOpenChange={(open) => !open && setGroupToDelete(null)}
        title="Delete this group?"
        description={`Content limited to ${groupToDelete?.name ?? ''} stays protected, and this group can no longer open it.`}
        confirmLabel="Delete group"
        busy={action.isPending}
        onConfirm={() => groupToDelete && action.mutate({ done: 'Group deleted', run: () => api.members.deleteGroup(groupToDelete.id) })}
      />
    </div>
  );
}
