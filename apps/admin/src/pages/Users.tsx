// PagePress v0.0.22 - 2026-12-30
// Users management page with invite system

import { useSearchParams } from 'react-router-dom';
import { roleLabel, type UserRole } from '@pagepress/types';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { useState, useEffect, useCallback } from 'react';
import { SYSTEM_ROLES, systemRolePermissions, type Permission } from '@pagepress/types';
import { api, type User, type Invite, type Role } from '@/lib/api';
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

  // Custom roles, to show their names and offer them in the selects
  const [customRoles, setCustomRoles] = useState<Role[]>([]);

  // Users state
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') ?? '');
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });

  // Invites state
  const [invites, setInvites] = useState<Invite[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(true);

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
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);

  // Submitting states
  const [submitting, setSubmitting] = useState(false);

  const fetchUsers = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await api.users.list({ page: pagination.page, limit: pagination.limit, search: searchQuery || undefined });
      setUsers(res.users);
      setPagination(res.pagination);
    } catch {
      setLoadError('Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [pagination.page, pagination.limit, searchQuery]);

  const fetchInvites = useCallback(async () => {
    try {
      const res = await api.invites.list();
      setInvites(res.invites);
    } catch {
      // Silently fail — invites may not be available
    } finally {
      setInvitesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    fetchInvites();
  }, [fetchInvites]);

  useEffect(() => {
    if (!canReadRoles) return;
    api.roles.list()
      .then((res) => setCustomRoles(res.roles.filter((r) => !r.isSystem)))
      .catch(() => toast.error('Failed to load roles'));
  }, [canReadRoles]);

  const roleName = (entry: { role: string; roleId?: string | null }) =>
    customRoles.find((r) => r.id === entry.roleId)?.name ??
    roleLabel(entry.role as UserRole);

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

  // A search result or the "New" menu can lead here
  const wantedSearch = searchParams.get('search');
  const wantsNew = searchParams.has('new');
  useEffect(() => {
    if (wantedSearch === null && !wantsNew) return;
    if (wantedSearch !== null) setSearchQuery(wantedSearch);
    if (wantsNew && canCreate) { setNewRole(defaultRole); setCreateOpen(true); }
    setSearchParams({}, { replace: true });
  }, [wantedSearch, wantsNew, canCreate, defaultRole, setSearchParams]);

  // Create user
  const handleCreate = async () => {
    setSubmitting(true);
    try {
      await api.users.create({ username: newUsername, email: newEmail, password: newPassword, ...roleInput(newRole) });
      toast.success('User created');
      setCreateOpen(false);
      setNewUsername(''); setNewEmail(''); setNewPassword('');
      fetchUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setSubmitting(false);
    }
  };

  // Edit user
  const handleEdit = async () => {
    if (!selectedUser) return;
    setSubmitting(true);
    try {
      const data: Parameters<typeof api.users.update>[1] = {};
      if (editUsername !== selectedUser.username) data.username = editUsername;
      if (editEmail !== selectedUser.email) data.email = editEmail;
      if (editRole !== roleValue(selectedUser)) Object.assign(data, roleInput(editRole));
      if (editPassword) data.password = editPassword;
      await api.users.update(selectedUser.id, data);
      toast.success('User updated');
      setEditOpen(false);
      fetchUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update user');
    } finally {
      setSubmitting(false);
    }
  };

  // Unlock user
  const handleUnlock = async (userId: string) => {
    try {
      await api.users.unlock(userId);
      toast.success('User unlocked');
      fetchUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to unlock user');
    }
  };

  // Create invite
  const handleCreateInvite = async () => {
    setSubmitting(true);
    try {
      const res = await api.invites.create({
        email: inviteEmail || undefined,
        ...roleInput(inviteRole),
        expiresInHours: parseInt(inviteHours, 10),
      });
      const link = `${window.location.origin}/pp-admin/register?invite=${res.invite.token}`;
      setGeneratedLink(link);
      fetchInvites();
      toast.success('Invite created');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create invite');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete invite
  const handleDeleteInvite = async (id: string) => {
    try {
      await api.invites.delete(id);
      toast.success('Invite deleted');
      fetchInvites();
    } catch {
      toast.error('Failed to delete invite');
    }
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
      <PageHeader title="Users" description="Manage users and invitations." />

      {loadError && <ErrorState message={loadError} onRetry={() => void fetchUsers()} />}

      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">Users</TabsTrigger>
          {canReadInvites && <TabsTrigger value="invites">Invites</TabsTrigger>}
        </TabsList>

        {/* ─── Users Tab ─── */}
        <TabsContent value="users" className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <Input
              placeholder="Search users..."
              aria-label="Search users"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPagination(p => ({ ...p, page: 1 })); }}
              className="max-w-sm"
            />
            <div className="flex-1" />
            {canCreate && (
              <Button onClick={() => { setNewRole(defaultRole); setCreateOpen(true); }}>Create User</Button>
            )}
          </div>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Username</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="w-[60px]"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                    </TableRow>
                  ) : users.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No users found.</TableCell>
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
                          <Badge variant="destructive">Failed logins</Badge>
                        ) : (
                          <Badge variant="outline">Active</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                      </TableCell>
                      <TableCell>
                        {(canUpdate || canDelete) && canManage(u) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" aria-label={`Actions for ${u.username}`}>···</Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {canUpdate && (
                              <DropdownMenuItem onClick={() => openEditDialog(u)}>Edit</DropdownMenuItem>
                            )}
                            {canUpdate && u.lockedAt && (
                              <DropdownMenuItem onClick={() => handleUnlock(u.id)}>Unlock</DropdownMenuItem>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive"
                                  disabled={u.id === currentUser?.id}
                                  onClick={() => { setSelectedUser(u); setDeleteOpen(true); }}
                                >
                                  Delete
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                Showing {users.length} of {pagination.total} users
              </p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={pagination.page <= 1}
                  onClick={() => setPagination(p => ({ ...p, page: p.page - 1 }))}>Previous</Button>
                <Button variant="outline" size="sm" disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPagination(p => ({ ...p, page: p.page + 1 }))}>Next</Button>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ─── Invites Tab ─── */}
        <TabsContent value="invites" className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="flex-1" />
            {canInvite && (
              <Button onClick={() => { setInviteOpen(true); setGeneratedLink(null); setInviteEmail(''); setInviteRole(defaultRole); setInviteHours('48'); }}>
                Create Invite Link
              </Button>
            )}
          </div>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="w-[100px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invitesLoading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">Loading...</TableCell>
                    </TableRow>
                  ) : invites.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No invites yet.</TableCell>
                    </TableRow>
                  ) : invites.map((inv) => {
                    const expired = new Date(inv.expiresAt) < new Date();
                    const used = !!inv.usedAt;
                    return (
                      <TableRow key={inv.id}>
                        <TableCell>{inv.email || <span className="text-muted-foreground">Any</span>}</TableCell>
                        <TableCell><Badge variant={roleBadgeVariant(inv.role)}>{roleName(inv)}</Badge></TableCell>
                        <TableCell>
                          {used ? <Badge variant="outline">Used</Badge>
                            : expired ? <Badge variant="destructive">Expired</Badge>
                            : <Badge variant="default">Active</Badge>}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {new Date(inv.expiresAt).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {new Date(inv.createdAt).toLocaleDateString()}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1">
                            {canDeleteInvites && (
                              <Button variant="ghost" size="sm" className="text-destructive"
                                onClick={() => handleDeleteInvite(inv.id)}>Delete</Button>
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
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create User</DialogTitle>
            <DialogDescription>Add a new user account.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Username</label>
              <Input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="username" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <Input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="user@example.com" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Password</label>
              <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Role</label>
              <Select value={newRole} onValueChange={setNewRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roleItems}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={submitting || !newUsername || !newEmail || !newPassword}>
              {submitting ? 'Creating...' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Edit User Dialog ─── */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>Update user details for {selectedUser?.username}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Username</label>
              <Input value={editUsername} onChange={(e) => setEditUsername(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <Input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Role</label>
              <Select value={editRole} onValueChange={setEditRole} disabled={selectedUser?.id === currentUser?.id}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {roleItems}
                  {/* Only offered here: invites and new users cannot be super admins */}
                  {currentUser?.role === 'super_admin' && <SelectItem value="super_admin">Super Admin</SelectItem>}
                </SelectContent>
              </Select>
              {editRole === 'super_admin' && selectedUser?.role !== 'super_admin' && (
                <p className="mt-1 text-xs text-destructive">
                  A super admin has full control, including over your own account.
                </p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">New Password</label>
              <Input type="password" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder="Leave blank to keep current" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={handleEdit} disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Delete User Dialog ─── */}
      {deleteOpen && selectedUser && (
        <DeleteUserDialog
          user={selectedUser}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => { setDeleteOpen(false); setSelectedUser(null); fetchUsers(); }}
        />
      )}

      {/* ─── Create Invite Dialog ─── */}
      <Dialog open={inviteOpen} onOpenChange={(open) => { setInviteOpen(open); if (!open) setGeneratedLink(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Invite Link</DialogTitle>
            <DialogDescription>Generate a one-time invite link for a new user.</DialogDescription>
          </DialogHeader>
          {generatedLink ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">Share this link with the new user:</p>
              <div className="flex gap-2">
                <Input readOnly value={generatedLink} className="flex-1 text-sm" />
                <Button variant="outline" onClick={() => {
                  navigator.clipboard.writeText(generatedLink).then(() => toast.success('Copied'));
                }}>Copy</Button>
              </div>
              <p className="text-xs text-muted-foreground">This link can only be used once. Copy it now: it cannot be shown again.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Email (optional)</label>
                <Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="user@example.com" />
                <p className="mt-1 text-xs text-muted-foreground">If set, only this email can use the invite.</p>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Role</label>
                <Select value={inviteRole} onValueChange={setInviteRole}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {roleItems}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Expires In</label>
                <Select value={inviteHours} onValueChange={setInviteHours}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">24 hours</SelectItem>
                    <SelectItem value="48">48 hours</SelectItem>
                    <SelectItem value="168">7 days</SelectItem>
                    <SelectItem value="720">30 days</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              {generatedLink ? 'Close' : 'Cancel'}
            </Button>
            {!generatedLink && (
              <Button onClick={handleCreateInvite} disabled={submitting}>
                {submitting ? 'Creating...' : 'Generate Link'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
