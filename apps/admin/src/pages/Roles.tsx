// PagePress v0.0.18 - 2026-03-01
// Roles management page with permission matrix editor

import { DataTable } from '@/components/admin/DataTable';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { useState, useEffect, useCallback } from 'react';
import { PERMISSION_GROUPS, ALL_PERMISSIONS, type Permission } from '@pagepress/types';
import { api, type Role } from '@/lib/api';
import { useCan } from '@/hooks/useCan';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';

export function RolesPage() {
  const canCreate = useCan('roles.create');
  const canUpdate = useCan('roles.update');
  const canDelete = useCan('roles.delete');
  const ownPermissions = useAuthStore((state) => state.user?.permissions);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Form
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPermissions, setFormPermissions] = useState<Record<string, boolean>>({});

  const fetchRoles = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await api.roles.list();
      setRoles(res.roles);
    } catch {
      setLoadError('Failed to load roles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchRoles(); }, [fetchRoles]);

  const openCreate = () => {
    setEditingRole(null);
    setFormName('');
    setFormDescription('');
    // Default all permissions to false
    const perms: Record<string, boolean> = {};
    ALL_PERMISSIONS.forEach(p => { perms[p] = false; });
    setFormPermissions(perms);
    setEditorOpen(true);
  };

  const openEdit = (role: Role) => {
    setEditingRole(role);
    setFormName(role.name);
    setFormDescription(role.description || '');
    // Merge existing permissions with all known permissions
    const perms: Record<string, boolean> = {};
    ALL_PERMISSIONS.forEach(p => { perms[p] = !!role.permissions[p]; });
    setFormPermissions(perms);
    setEditorOpen(true);
  };

  const readOnly = editingRole ? editingRole.isSystem || !canUpdate : !canCreate;
  // A permission you do not have can be kept or removed, but not switched on
  const locked = (permission: Permission) =>
    readOnly || (!ownPermissions?.includes(permission) && !editingRole?.permissions[permission]);

  const toggleGroupAll = (permissions: Permission[]) => {
    const allOn = permissions.every(p => formPermissions[p]);
    setFormPermissions(prev => {
      const next = { ...prev };
      permissions.forEach(p => { next[p] = !allOn; });
      return next;
    });
  };

  const handleSave = async () => {
    setSubmitting(true);
    try {
      if (editingRole) {
        await api.roles.update(editingRole.id, {
          name: formName,
          description: formDescription || null,
          permissions: formPermissions,
        });
        toast.success('Role updated');
      } else {
        await api.roles.create({
          name: formName,
          description: formDescription || undefined,
          permissions: formPermissions,
        });
        toast.success('Role created');
      }
      setEditorOpen(false);
      fetchRoles();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save role');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingRole) return;
    setSubmitting(true);
    try {
      await api.roles.delete(editingRole.id);
      toast.success('Role deleted');
      setDeleteOpen(false);
      setEditingRole(null);
      fetchRoles();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete role');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Roles" description="Manage roles and their permissions.">
        {canCreate && <Button onClick={openCreate}>Create Role</Button>}
      </PageHeader>

      {loadError && <ErrorState message={loadError} onRetry={() => void fetchRoles()} />}

      <Card>
        <CardContent className="p-0">
          <DataTable<Role>
            rows={roles}
            rowKey={(role) => role.id}
            loading={loading}
            empty="No roles found."
            columns={[
              { id: 'name', header: 'Name', className: 'font-medium', cell: (role) => role.name },
              { id: 'description', header: 'Description', className: 'text-muted-foreground', cell: (role) => role.description || '—' },
              {
                id: 'type', header: 'Type',
                cell: (role) => (role.isSystem ? <Badge variant="secondary">System</Badge> : <Badge variant="outline">Custom</Badge>),
              },
              {
                id: 'permissions', header: 'Permissions', className: 'text-muted-foreground',
                cell: (role) => `${ALL_PERMISSIONS.filter((p) => role.permissions[p]).length}/${ALL_PERMISSIONS.length}`,
              },
              {
                id: 'actions', label: 'Actions', className: 'w-[80px]',
                cell: (role) => (
                  <Button variant="ghost" size="sm" onClick={() => openEdit(role)}>
                    {role.isSystem || !canUpdate ? 'View' : 'Edit'}
                  </Button>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>

      {/* ─── Role Editor Dialog ─── */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRole ? `${readOnly ? 'Role' : 'Edit Role'}: ${editingRole.name}` : 'Create Role'}</DialogTitle>
            <DialogDescription>
              {editingRole?.isSystem ? 'System roles are built in and cannot be changed.' : 'Set the name and permissions for this role.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">Name</label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  disabled={readOnly}
                  placeholder="Role name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Description</label>
                <Input
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  disabled={readOnly}
                  placeholder="Optional description"
                />
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium mb-3">Permissions</h3>
              <div className="space-y-4">
                {PERMISSION_GROUPS.map((group) => {
                  const perms = group.permissions.map(p => p.name);
                  const allOn = perms.every(p => formPermissions[p]);
                  return (
                    <Card key={group.label}>
                      <CardHeader className="py-3 px-4">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-sm">{group.label}</CardTitle>
                          <Button
                            variant="ghost" size="sm"
                            className="text-xs h-6"
                            disabled={perms.some(locked)}
                            onClick={() => toggleGroupAll(perms)}
                          >
                            {allOn ? 'Deselect All' : 'Select All'}
                          </Button>
                        </div>
                      </CardHeader>
                      <CardContent className="py-2 px-4">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {group.permissions.map(({ name, label }) => (
                            <label key={name} className="flex items-center gap-2 text-sm cursor-pointer">
                              <Switch
                                checked={!!formPermissions[name]}
                                onCheckedChange={(checked) => {
                                  setFormPermissions(prev => ({ ...prev, [name]: checked }));
                                }}
                                disabled={locked(name)}
                              />
                              {label}
                            </label>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter className="flex gap-2">
            {editingRole && !editingRole.isSystem && canDelete && (
              <Button variant="destructive" onClick={() => { setEditorOpen(false); setDeleteOpen(true); }} className="mr-auto">
                Delete
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditorOpen(false)}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly && (
              <Button onClick={handleSave} disabled={submitting || !formName}>
                {submitting ? 'Saving...' : 'Save'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Delete Role Dialog ─── */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Role</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete <strong>{editingRole?.name}</strong>? Users assigned this role will not be affected, but the role will no longer be available.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={submitting}>
              {submitting ? 'Deleting...' : 'Delete Role'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
