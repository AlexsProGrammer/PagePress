// Permissions of active plugins, in addition to the ones of the core

export interface PluginPermissionGroup {
  label: string;
  permissions: Array<{ name: string; label: string }>;
}

const groups = new Map<string, PluginPermissionGroup>();

export function addPluginPermissions(pluginId: string, label: string, permissions: ReadonlyArray<{ name: string; label: string }>): void {
  const group = groups.get(pluginId) ?? { label, permissions: [] };
  for (const { name, label: text } of permissions) {
    if (!/^[a-z][a-z0-9_]{0,39}(\.[a-z][a-z0-9_]{0,39})?$/.test(name)) throw new Error(`"${name}" is not a permission name`);
    const full = `${pluginId}.${name}`;
    if (!group.permissions.some((p) => p.name === full)) group.permissions.push({ name: full, label: text });
  }
  groups.set(pluginId, group);
}

export function removePluginPermissions(pluginId: string): void {
  groups.delete(pluginId);
}

export function pluginPermissionGroups(): PluginPermissionGroup[] {
  return [...groups.values()];
}

export function pluginPermissionNames(): string[] {
  return pluginPermissionGroups().flatMap((group) => group.permissions.map((p) => p.name));
}
