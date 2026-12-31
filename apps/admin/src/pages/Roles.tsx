// PagePress v0.0.43 - 2026-12-31
// Roles management page with permission matrix editor

import { DataTable } from '@/components/admin/DataTable';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useListParams } from '@/hooks/useListParams';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { PERMISSION_GROUPS } from '@pagepress/types';
import { api, type Role } from '@/api';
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
import { t } from '@/i18n';

export function RolesPage() {
  const canCreate = useCan('roles.create');
  const canUpdate = useCan('roles.update');
  const canDelete = useCan('roles.delete');
  const ownPermissions = useAuthStore((state) => state.user?.permissions);
  const client = useQueryClient();
  const list = useListParams();
  const rolesQuery = useQuery({ queryKey: ['roles'], queryFn: () => api.roles.list() });
  const roles = (rolesQuery.data?.roles ?? []).filter((role) => role.name.toLowerCase().includes(list.search.toLowerCase()));

  const pluginQuery = useQuery({ queryKey: ['roles', 'plugin-permissions'], queryFn: () => api.roles.pluginPermissions() });
  const groups: ReadonlyArray<{ label: string; permissions: ReadonlyArray<{ name: string; label: string }> }> =
    [...PERMISSION_GROUPS, ...(pluginQuery.data?.groups ?? [])];
  const allPermissions = groups.flatMap((group) => group.permissions.map((p) => p.name));

  // Dialog state
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);

  // Form
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formPermissions, setFormPermissions] = useState<Record<string, boolean>>({});

  const openCreate = () => {
    setEditingRole(null);
    setFormName('');
    setFormDescription('');
    // Default all permissions to false
    const perms: Record<string, boolean> = {};
    allPermissions.forEach(p => { perms[p] = false; });
    setFormPermissions(perms);
    setEditorOpen(true);
  };

  const openEdit = (role: Role) => {
    setEditingRole(role);
    setFormName(role.name);
    setFormDescription(role.description || '');
    // Merge existing permissions with all known permissions
    const perms: Record<string, boolean> = {};
    allPermissions.forEach(p => { perms[p] = !!role.permissions[p]; });
    // Permissions of a plugin that is not active are kept as they are
    setFormPermissions(perms);
    setEditorOpen(true);
  };

  const readOnly = editingRole ? editingRole.isSystem || !canUpdate : !canCreate;
  // A permission you do not have can be kept or removed, but not switched on
  const locked = (permission: string) =>
    readOnly || (!(ownPermissions as readonly string[] | undefined)?.includes(permission) && !editingRole?.permissions[permission]);

  const toggleGroupAll = (permissions: string[]) => {
    const allOn = permissions.every(p => formPermissions[p]);
    setFormPermissions(prev => {
      const next = { ...prev };
      permissions.forEach(p => { next[p] = !allOn; });
      return next;
    });
  };

  const refresh = () => client.invalidateQueries({ queryKey: ['roles'] });

  const save = useMutation({
    mutationFn: async () => {
      if (editingRole) {
        await api.roles.update(editingRole.id, { name: formName, description: formDescription || null, permissions: formPermissions });
      } else {
        await api.roles.create({ name: formName, description: formDescription || undefined, permissions: formPermissions });
      }
    },
    onSuccess: () => {
      toast.success(editingRole ? t('Role updated') : t('Role created'));
      setEditorOpen(false);
      void refresh();
    },
    onError: (err) => toast.error(errorMessage(err, t('Failed to save role'))),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.roles.delete(id),
    onSuccess: () => {
      toast.success(t('Role deleted'));
      setDeleteOpen(false);
      setEditingRole(null);
      void refresh();
    },
    onError: (err) => toast.error(errorMessage(err, t('Failed to delete role'))),
  });

  const dirty = editorOpen && !readOnly && (
    formName !== (editingRole?.name ?? '')
    || formDescription !== (editingRole?.description ?? '')
    || allPermissions.some((p) => !!formPermissions[p] !== !!editingRole?.permissions[p])
  );
  useUnsavedChanges(dirty);
  const closeEditor = (open: boolean) => {
    if (open || !dirty || window.confirm(UNSAVED_MESSAGE)) setEditorOpen(open);
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Roles')} description={t('Manage roles and their permissions.')}>
        {canCreate && <Button onClick={openCreate}>{t('Create Role')}</Button>}
      </PageHeader>

      {rolesQuery.error && <ErrorState message={errorMessage(rolesQuery.error, t('Failed to load roles'))} onRetry={() => void rolesQuery.refetch()} />}

      <Input className="max-w-sm" placeholder={t('Search roles...')} aria-label={t('Search roles')} value={list.text} onChange={(e) => list.setText(e.target.value)} />

      <Card>
        <CardContent className="p-0">
          <DataTable<Role>
            rows={roles}
            rowKey={(role) => role.id}
            loading={rolesQuery.isPending}
            empty={t('No roles found.')}
            columns={[
              { id: 'name', header: t('Name'), className: 'font-medium', cell: (role) => (role.isSystem ? t(role.name) : role.name) },
              { id: 'description', header: t('Description'), className: 'text-muted-foreground', cell: (role) => role.description || '—' },
              {
                id: 'type', header: t('Type'),
                cell: (role) => (role.isSystem ? <Badge variant="secondary">{t('System')}</Badge> : <Badge variant="outline">{t('Custom')}</Badge>),
              },
              {
                id: 'permissions', header: t('Permissions'), className: 'text-muted-foreground',
                cell: (role) => `${allPermissions.filter((p) => role.permissions[p]).length}/${allPermissions.length}`,
              },
              {
                id: 'actions', label: t('Actions'), className: 'w-[80px]',
                cell: (role) => (
                  <Button variant="ghost" size="sm" onClick={() => openEdit(role)}>
                    {role.isSystem || !canUpdate ? t('View') : t('Edit')}
                  </Button>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>

      {/* ─── Role Editor Dialog ─── */}
      <Dialog open={editorOpen} onOpenChange={closeEditor}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRole ? `${readOnly ? t('Role') : t('Edit Role')}: ${editingRole.name}` : t('Create Role')}</DialogTitle>
            <DialogDescription>
              {editingRole?.isSystem ? t('System roles are built in and cannot be changed.') : t('Set the name and permissions for this role.')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium mb-1">{t('Name')}</label>
                <Input
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  disabled={readOnly}
                  placeholder={t('Role name')}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t('Description')}</label>
                <Input
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  disabled={readOnly}
                  placeholder={t('Optional description')}
                />
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium mb-3">{t('Permissions')}</h3>
              <div className="space-y-4">
                {groups.map((group) => {
                  const perms = group.permissions.map(p => p.name);
                  const allOn = perms.every(p => formPermissions[p]);
                  return (
                    <Card key={group.label}>
                      <CardHeader className="py-3 px-4">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-sm">{t(group.label)}</CardTitle>
                          <Button
                            variant="ghost" size="sm"
                            className="text-xs h-6"
                            disabled={perms.some(locked)}
                            onClick={() => toggleGroupAll(perms)}
                          >
                            {allOn ? t('Deselect All') : t('Select All')}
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
                              {t(label)}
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
                {t('Delete')}
              </Button>
            )}
            <Button variant="outline" onClick={() => closeEditor(false)}>
              {readOnly ? t('Close') : t('Cancel')}
            </Button>
            {!readOnly && (
              <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!formName}>
                {save.isPending ? t('Saving...') : t('Save')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Delete Role Dialog ─── */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Delete Role')}</DialogTitle>
            <DialogDescription>
              {t('Are you sure you want to delete')}{' '}<strong>{editingRole?.name}</strong>{t('? Users assigned this role will not be affected, but the role will no longer be available.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>{t('Cancel')}</Button>
            <Button variant="destructive" onClick={() => editingRole && remove.mutate(editingRole.id)} loading={remove.isPending}>
              {remove.isPending ? t('Deleting...') : t('Delete Role')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
