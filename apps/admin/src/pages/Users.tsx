// PagePress v0.0.43 - 2026-12-31
// Users management page with invite system

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { userKeys } from '@/api/users';
import { Pagination } from '@/components/admin/Pagination';
import { useListParams } from '@/hooks/useListParams';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage, formatDate, relativeTime } from '@/lib/format';
import { roleLabel, type UserRole } from '@pagepress/types';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { useState, useEffect } from 'react';
import { SYSTEM_ROLES, systemRolePermissions, type Permission } from '@pagepress/types';
import { api, type User, type Role } from '@/api';
import { useCan } from '@/hooks/useCan';
import { DeleteUserDialog } from '@/components/DeleteUserDialog';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';
import { t, dateLocale } from '@/i18n';

/** The value of the role select: a system role name, or the ID of a custom role */
const roleValue = (user: { role: string; roleId?: string | null }) => user.roleId ?? user.role;

/** What to send for a selected value */
const roleInput = (value: string) =>
  value === 'super_admin' || SYSTEM_ROLES.some((r) => r.role === value) ? { role: value } : { roleId: value };

const roleBadgeVariant = (role: string) => {
  switch (role) {
    case 'super_admin':
    case 'admin': return 'destructive' as const;
    case 'editor': return 'default' as const;
    default: return 'secondary' as const;
  }
};

export function UsersPage() {
  const { user: currentUser } = useAuthStore();
  const canCreate = useCan('users.create');
  const canUpdate = useCan('users.update');
  const canDelete = useCan('users.delete');
  const canReadRoles = useCan('roles.read');
  const canReadInvites = useCan('invites.read');
  const canInvite = useCan('invites.create');
  const canDeleteInvites = useCan('invites.delete');

  const client = useQueryClient();
  const list = useListParams();
  const tab = list.get('tab', 'users');

  const params = { page: list.page, limit: 20, search: list.search || undefined };
  const usersQuery = useQuery({
    queryKey: [...userKeys.all, 'list', params],
    queryFn: ({ signal }) => api.users.list(params, signal),
    placeholderData: keepPreviousData,
  });
  const users = usersQuery.data?.users ?? [];
  const invitesQuery = useQuery({ queryKey: ['invites'], queryFn: () => api.invites.list(), enabled: canReadInvites });
  const invites = invitesQuery.data?.invites ?? [];
  const pending = invites.filter((invite) => !invite.usedAt && new Date(invite.expiresAt) > new Date());
  // Open invites are people who are on their way: they are listed after the users, on the first page
  const invited = list.page === 1
    ? pending.filter((invite) => !list.search || (invite.email ?? '').toLowerCase().includes(list.search.toLowerCase()))
    : [];
  // Custom roles, to show their names and offer them in the selects
  const rolesQuery = useQuery({ queryKey: ['roles'], queryFn: () => api.roles.list(), enabled: canReadRoles });
  const customRoles: Role[] = rolesQuery.data?.roles.filter((r) => !r.isSystem) ?? [];

  // Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  // Create user form
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState('editor');

  // Edit user form
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editPassword, setEditPassword] = useState('');

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');
  const [inviteHours, setInviteHours] = useState('48');
  const [sendByEmail, setSendByEmail] = useState(true);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);

  const roleName = (entry: { role: string; roleId?: string | null }) =>
    customRoles.find((r) => r.id === entry.roleId)?.name ??
    t(roleLabel(entry.role as UserRole));

  // The server only accepts roles and users that do not exceed your own permissions
  const holds = (permissions: readonly Permission[]) =>
    permissions.every((p) => currentUser?.permissions?.includes(p));
  const permissionsOf = (entry: { role: User['role']; roleId?: string | null }) => {
    const custom = customRoles.find((r) => r.id === entry.roleId);
    return custom
      ? systemRolePermissions('super_admin').filter((p) => custom.permissions[p])
      : systemRolePermissions(entry.role);
  };
  const canManage = (u: User) =>
    u.id === currentUser?.id ||
    (u.role === 'super_admin' ? currentUser?.role === 'super_admin' : holds(permissionsOf(u)));

  const roleOptions = [
    ...SYSTEM_ROLES.filter((r) => holds(r.permissions)).map((r) => ({ value: r.role as string, label: r.name })),
    ...customRoles
      .filter((r) => holds(permissionsOf({ role: 'viewer', roleId: r.id })))
      .map((r) => ({ value: r.id, label: r.name })),
  ];
  const roleItems = roleOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>);
  // Preselect a role that may actually be granted
  const defaultRole = roleOptions.some((o) => o.value === 'editor') ? 'editor' : roleOptions.at(-1)?.value ?? '';

  // The "New" menu leads here
  const wantsNew = list.params.has('new');
  const { set } = list;
  // Opened while rendering; the effect only tidies the address afterwards
  if (wantsNew && canCreate && !createOpen) { setNewRole(defaultRole); setCreateOpen(true); }
  useEffect(() => {
    if (wantsNew) set({ new: null }, true);
  }, [wantsNew, set]);

  const refreshUsers = () => client.invalidateQueries({ queryKey: userKeys.all });
  const refreshInvites = () => client.invalidateQueries({ queryKey: ['invites'] });
  const failed = (fallback: string) => (err: unknown) => toast.error(errorMessage(err, fallback));
  const inviteUrl = (token: string) => `${window.location.origin}/pp-admin/register?invite=${token}`;

  // A failed save keeps the dialog and what was typed
  const create = useMutation({
    mutationFn: () => api.users.create({ username: newUsername, email: newEmail, password: newPassword, ...roleInput(newRole) }),
    onSuccess: () => {
      toast.success(t('User created'));
      setCreateOpen(false);
      setNewUsername(''); setNewEmail(''); setNewPassword('');
      void refreshUsers();
    },
    onError: failed(t('Failed to create user')),
  });

  const edit = useMutation({
    mutationFn: (user: User) => {
      const data: Parameters<typeof api.users.update>[1] = {};
      if (editUsername !== user.username) data.username = editUsername;
      if (editEmail !== user.email) data.email = editEmail;
      if (editRole !== roleValue(user)) Object.assign(data, roleInput(editRole));
      if (editPassword) data.password = editPassword;
      return api.users.update(user.id, data);
    },
    onSuccess: () => {
      toast.success(t('User updated'));
      setEditOpen(false);
      void refreshUsers();
    },
    onError: failed(t('Failed to update user')),
  });

  const unlock = useMutation({
    mutationFn: (userId: string) => api.users.unlock(userId),
    onSuccess: () => { toast.success(t('User unlocked')); void refreshUsers(); },
    onError: failed(t('Failed to unlock user')),
  });

  const invite = useMutation({
    mutationFn: () => api.invites.create({
      email: inviteEmail || undefined,
      ...roleInput(inviteRole),
      expiresInHours: parseInt(inviteHours, 10),
      send: !!inviteEmail && sendByEmail,
    }),
    onSuccess: (res) => {
      setGeneratedLink(inviteUrl(res.invite.token!));
      toast.success(res.invite.sent ? t('Invite sent by email') : t('Invite created'));
      void refreshInvites();
    },
    onError: failed(t('Failed to create invite')),
  });

  // Only a hash of a link is stored, so copying makes a new one
  const copyLink = useMutation({
    mutationFn: (id: string) => api.invites.newLink(id),
    onSuccess: ({ token }) => {
      const link = inviteUrl(token);
      setGeneratedLink(link);
      setInviteOpen(true);
      // Without https the browser may refuse; the link is shown in the dialog either way
      navigator.clipboard?.writeText(link).then(
        () => toast.success(t('New link copied. The old one no longer works')),
        () => undefined,
      );
    },
    onError: failed(t('Failed to create a link')),
  });

  const removeInvite = useMutation({
    mutationFn: (id: string) => api.invites.delete(id),
    onSuccess: () => { toast.success(t('Invite deleted')); void refreshInvites(); },
    onError: failed(t('Failed to delete invite')),
  });

  const createDirty = createOpen && !!(newUsername || newEmail || newPassword);
  const editDirty = editOpen && !!selectedUser && (editUsername !== selectedUser.username
    || editEmail !== selectedUser.email || editRole !== roleValue(selectedUser) || !!editPassword);
  useUnsavedChanges(createDirty || editDirty);
  const closing = (dirty: boolean, setOpen: (open: boolean) => void) => (open: boolean) => {
    if (open || !dirty || window.confirm(UNSAVED_MESSAGE)) setOpen(open);
  };

  const openEditDialog = (u: User) => {
    setSelectedUser(u);
    setEditUsername(u.username);
    setEditEmail(u.email);
    setEditRole(roleValue(u));
    setEditPassword('');
    setEditOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Users')} description={t('Manage users and invitations.')} />

      {usersQuery.error && <ErrorState message={errorMessage(usersQuery.error, t('Failed to load users'))} onRetry={() => void usersQuery.refetch()} />}

      <Tabs value={tab} onValueChange={(value) => set({ tab: value === 'users' ? null : value }, true)}>
        <TabsList>
          <TabsTrigger value="users">{t('Users')}</TabsTrigger>
          {canReadInvites && <TabsTrigger value="invites">{t('Invites')}</TabsTrigger>}
        </TabsList>

        {/* ─── Users Tab ─── */}
        <TabsContent value="users" className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <Input
              placeholder={t('Search users...')}
              aria-label={t('Search users')}
              value={list.text}
              onChange={(e) => list.setText(e.target.value)}
              className="max-w-sm"
            />
            <div className="flex-1" />
            {canCreate && (
              <Button onClick={() => { setNewRole(defaultRole); setCreateOpen(true); }}>{t('Create User')}</Button>
            )}
          </div>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Username')}</TableHead>
                    <TableHead>{t('Email')}</TableHead>
                    <TableHead>{t('Role')}</TableHead>
                    <TableHead>{t('Status')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('Last login')}</TableHead>
                    <TableHead className="hidden lg:table-cell">{t('Created')}</TableHead>
                    <TableHead className="w-[60px]"><span className="sr-only">{t('Actions')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usersQuery.isPending ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">{t('Loading...')}</TableCell>
                    </TableRow>
                  ) : users.length === 0 && invited.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">{t('No users found.')}</TableCell>
                    </TableRow>
                  ) : users.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">{u.username}</TableCell>
                      <TableCell>{u.email}</TableCell>
                      <TableCell>
                        <Badge variant={roleBadgeVariant(u.role)}>{roleName(u)}</Badge>
                      </TableCell>
                      <TableCell>
                        {u.lockedAt ? (
                          <Badge variant="destructive">{t('Locked')}</Badge>
                        ) : (
                          <Badge variant="outline">{t('Active')}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                        {u.lastLoginAt ? relativeTime(u.lastLoginAt) : t('Never')}
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                        {u.createdAt ? formatDate(u.createdAt) : '—'}
                      </TableCell>
                      <TableCell>
                        {(canUpdate || canDelete) && canManage(u) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" aria-label={t('Actions for {{username}}', { username: u.username })}>···</Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {canUpdate && (
                              <DropdownMenuItem onClick={() => openEditDialog(u)}>{t('Edit')}</DropdownMenuItem>
                            )}
                            {canUpdate && u.lockedAt && (
                              <DropdownMenuItem onClick={() => unlock.mutate(u.id)}>{t('Unlock')}</DropdownMenuItem>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive"
                                  disabled={u.id === currentUser?.id}
                                  onClick={() => { setSelectedUser(u); setDeleteOpen(true); }}
                                >
                                  {t('Delete')}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {invited.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="text-muted-foreground">—</TableCell>
                      <TableCell>{inv.email || <span className="text-muted-foreground">{t('Anyone with the link')}</span>}</TableCell>
                      <TableCell><Badge variant={roleBadgeVariant(inv.role)}>{roleName(inv)}</Badge></TableCell>
                      <TableCell><Badge variant="secondary">{t('Invited')}</Badge></TableCell>
                      <TableCell className="hidden md:table-cell" />
                      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{formatDate(inv.createdAt)}</TableCell>
                      <TableCell>
                        {canInvite && (
                          <Button variant="ghost" size="sm" disabled={copyLink.isPending} onClick={() => copyLink.mutate(inv.id)}>
                            {t('Copy invite link')}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Pagination page={list.page} totalPages={usersQuery.data?.pagination.totalPages ?? 0} onChange={(page) => set({ page: String(page) })} />
        </TabsContent>

        {/* ─── Invites Tab ─── */}
        <TabsContent value="invites" className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="flex-1" />
            {canInvite && (
              <Button onClick={() => { setInviteOpen(true); setGeneratedLink(null); setInviteEmail(''); setInviteRole(defaultRole); setInviteHours('48'); }}>
                {t('Create Invite Link')}
              </Button>
            )}
          </div>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Email')}</TableHead>
                    <TableHead>{t('Role')}</TableHead>
                    <TableHead>{t('Status')}</TableHead>
                    <TableHead>{t('Expires')}</TableHead>
                    <TableHead>{t('Created')}</TableHead>
                    <TableHead className="w-[100px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invitesQuery.isPending ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">{t('Loading...')}</TableCell>
                    </TableRow>
                  ) : invites.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">{t('No invites yet.')}</TableCell>
                    </TableRow>
                  ) : invites.map((inv) => {
                    const expired = new Date(inv.expiresAt) < new Date();
                    const used = !!inv.usedAt;
                    return (
                      <TableRow key={inv.id}>
                        <TableCell>{inv.email || <span className="text-muted-foreground">{t('Any')}</span>}</TableCell>
                        <TableCell><Badge variant={roleBadgeVariant(inv.role)}>{roleName(inv)}</Badge></TableCell>
                        <TableCell>
                          {used ? <Badge variant="outline">{t('Used')}</Badge>
                            : expired ? <Badge variant="destructive">{t('Expired')}</Badge>
                            : <Badge variant="default">{t('Active')}</Badge>}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {new Date(inv.expiresAt).toLocaleDateString(dateLocale)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {new Date(inv.createdAt).toLocaleDateString(dateLocale)}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1">
                            {canDeleteInvites && (
                              <Button variant="ghost" size="sm" className="text-destructive"
                                disabled={removeInvite.isPending} onClick={() => removeInvite.mutate(inv.id)}>{t('Delete')}</Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ─── Create User Dialog ─── */}
      <Dialog open={createOpen} onOpenChange={closing(createDirty, setCreateOpen)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Create User')}</DialogTitle>
            <DialogDescription>{t('Add a new user account.')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">{t('Username')}</label>
              <Input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="username" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('Email')}</label>
              <Input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder={t('user@example.com')} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('Password')}</label>
              <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('Role')}</label>
              <Select value={newRole} onValueChange={setNewRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roleItems}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => closing(createDirty, setCreateOpen)(false)}>{t('Cancel')}</Button>
            <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!newUsername || !newEmail || !newPassword}>
              {create.isPending ? t('Creating...') : t('Create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Edit User Dialog ─── */}
      <Dialog open={editOpen} onOpenChange={closing(editDirty, setEditOpen)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Edit User')}</DialogTitle>
            <DialogDescription>{t('Update user details for')}{' '}{selectedUser?.username}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">{t('Username')}</label>
              <Input value={editUsername} onChange={(e) => setEditUsername(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('Email')}</label>
              <Input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('Role')}</label>
              <Select value={editRole} onValueChange={setEditRole} disabled={selectedUser?.id === currentUser?.id}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roleItems}
                  {/* Only offered here: invites and new users cannot be super admins */}
                  {currentUser?.role === 'super_admin' && <SelectItem value="super_admin">{t('Super Admin')}</SelectItem>}
                </SelectContent>
              </Select>
              {editRole === 'super_admin' && selectedUser?.role !== 'super_admin' && (
                <p className="mt-1 text-xs text-destructive">
                  {t('A super admin has full control, including over your own account.')}
                </p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">{t('New Password')}</label>
              <Input type="password" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder={t('Leave blank to keep current')} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => closing(editDirty, setEditOpen)(false)}>{t('Cancel')}</Button>
            <Button onClick={() => selectedUser && edit.mutate(selectedUser)} loading={edit.isPending}>
              {edit.isPending ? t('Saving...') : t('Save Changes')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Delete User Dialog ─── */}
      {deleteOpen && selectedUser && (
        <DeleteUserDialog
          user={selectedUser}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => { setDeleteOpen(false); setSelectedUser(null); void refreshUsers(); }}
        />
      )}

      {/* ─── Create Invite Dialog ─── */}
      <Dialog open={inviteOpen} onOpenChange={(open) => { setInviteOpen(open); if (!open) setGeneratedLink(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Create Invite Link')}</DialogTitle>
            <DialogDescription>{t('Generate a one-time invite link for a new user.')}</DialogDescription>
          </DialogHeader>
          {generatedLink ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">{t('Share this link with the new user:')}</p>
              <div className="flex gap-2">
                <Input readOnly value={generatedLink} className="flex-1 text-sm" />
                <Button variant="outline" onClick={() => {
                  navigator.clipboard.writeText(generatedLink).then(() => toast.success(t('Copied')));
                }}>{t('Copy')}</Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('This link can only be used once. Copy it now: it cannot be shown again.')}</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">{t('Email (optional)')}</label>
                <Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder={t('user@example.com')} />
                <p className="mt-1 text-xs text-muted-foreground">{t('If set, only this email can use the invite.')}</p>
                {inviteEmail && (
                  <label className="mt-2 flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4" checked={sendByEmail} onChange={(e) => setSendByEmail(e.target.checked)} />
                    {t('Send the link by email')}
                  </label>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t('Role')}</label>
                <Select value={inviteRole} onValueChange={setInviteRole}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {roleItems}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t('Expires In')}</label>
                <Select value={inviteHours} onValueChange={setInviteHours}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">{t('24 hours')}</SelectItem>
                    <SelectItem value="48">{t('48 hours')}</SelectItem>
                    <SelectItem value="168">{t('7 days')}</SelectItem>
                    <SelectItem value="720">{t('30 days')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              {generatedLink ? t('Close') : t('Cancel')}
            </Button>
            {!generatedLink && (
              <Button onClick={() => invite.mutate()} loading={invite.isPending}>
                {invite.isPending ? t('Creating...') : t('Generate Link')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
