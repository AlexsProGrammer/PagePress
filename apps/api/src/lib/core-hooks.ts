// What PagePress itself does when something happens: the activity log and clearing of caches.
// Priority 0, so that a cache is cleared before anybody else hears of the change

import type { Hooks, Origin } from '@pagepress/plugin-sdk';
import { logActivity } from './activity-log.js';
import { refreshMediaCache } from './media-library.js';
import { clearSettingsCache } from './settings-service.js';
import { registerScriptFilters } from './scripts.js';

const CORE = { owner: 'core', priority: 0 };

/** One entry about something a person did */
function record(
  { user, ip }: Origin,
  action: string,
  target: { type: string; id?: string; name?: string },
  details?: Record<string, unknown>,
): Promise<void> {
  return logActivity({
    userId: user.id,
    username: user.username,
    action,
    entityType: target.type,
    entityId: target.id,
    entityName: target.name,
    details,
    ipAddress: ip,
  });
}

export function registerCoreHooks(hooks: Hooks): void {
  hooks.removeOwner(CORE.owner);
  const { actions } = hooks;
  registerScriptFilters(hooks, CORE.owner);

  for (const [name, verb] of [
    ['page.published', 'publish'], ['page.unpublished', 'unpublish'], ['page.deleted', 'delete'],
  ] as const) {
    actions.on(name, (event: Parameters<typeof record>[0] & { page: { id: string; title: string; type: string }; bulk?: boolean; replacementId?: string }) => {
      const type = event.page.type === 'template' ? 'template' : 'page';
      const details = {
        ...(event.bulk ? { bulk: true } : {}),
        ...(event.replacementId ? { replacementId: event.replacementId } : {}),
      };
      return record(event, `${type === 'template' && verb === 'delete' ? 'template' : 'page'}.${verb}`,
        { type, id: event.page.id, name: event.page.title },
        Object.keys(details).length > 0 ? details : undefined);
    }, CORE);
  }

  for (const [name, verb] of [
    ['entry.published', 'publish'], ['entry.unpublished', 'unpublish'], ['entry.deleted', 'delete'],
  ] as const) {
    actions.on(name, (event) => record(event, `entry.${verb}`,
      { type: 'entry', id: event.entry.id, name: event.entry.title },
      { type: event.entry.type, ...(event.bulk ? { bulk: true } : {}) }), CORE);
  }

  actions.on('media.uploaded', async (event) => {
    await refreshMediaCache();
    await record(event, 'media.upload', { type: 'media', id: event.media.id, name: event.media.originalName },
      { filename: event.media.filename, size: event.media.size });
  }, CORE);
  actions.on('media.updated', () => refreshMediaCache(), CORE);
  actions.on('media.deleted', async (event) => {
    await refreshMediaCache();
    await record(event, 'media.delete', { type: 'media', id: event.media.id, name: event.media.originalName },
      { filename: event.media.filename, usedIn: event.usedIn, forced: event.forced });
  }, CORE);

  actions.on('user.created', (event) => {
    const action = { setup: 'setup.complete', invite: 'user.register', admin: 'user.create' }[event.via];
    return record(event, action, { type: 'user', id: event.created.id, name: event.created.username });
  }, CORE);
  actions.on('user.login', (event) =>
    record(event, 'user.login', { type: 'user', id: event.user.id, name: event.user.username }), CORE);
  // The entry for user.delete is written by the statement that deletes, with the numbers from before

  actions.on('settings.updated', async ({ user, ip, keys, reset }) => {
    clearSettingsCache();
    if (user) {
      await record({ user, ip }, reset ? 'settings.reset' : 'settings.update',
        { type: 'settings', name: keys.join(', ') }, { keys });
    }
  }, CORE);
  actions.on('theme.updated', async ({ user, ip, sections }) => {
    if (user) await record({ user, ip }, 'theme_updated', { type: 'theme' }, { sections });
  }, CORE);
}
