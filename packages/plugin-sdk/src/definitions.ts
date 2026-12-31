// Every hook of PagePress with its description and data, for the documentation and the hook overview.
// The type check fails when a hook of the maps in types.ts is missing here, or the other way round

import type { CoreActionMap, CoreFilterMap } from './types.js';

export type HookKind = 'action' | 'filter' | 'guard';

export interface HookInfo {
  kind: HookKind;
  description: string;
  /** What the handler gets */
  data: string;
}

export interface HookDefinition extends HookInfo {
  name: string;
}

const actions = {
  'page.saved': { kind: 'action', description: 'A page or template was stored, drafts and autosaves included', data: 'page, user, reason' },
  'page.published': { kind: 'action', description: 'A page or template went live', data: 'page, user, ip, bulk' },
  'page.unpublished': { kind: 'action', description: 'A page or template was taken offline', data: 'page, user, ip, bulk' },
  'page.deleted': { kind: 'action', description: 'A page or template was moved to the trash', data: 'page, user, ip, bulk, replacementId' },
  'entry.saved': { kind: 'action', description: 'An entry of a content type was stored, drafts included', data: 'entry, user, reason' },
  'entry.published': { kind: 'action', description: 'An entry went live', data: 'entry, user, ip, bulk' },
  'entry.unpublished': { kind: 'action', description: 'An entry was taken offline', data: 'entry, user, ip, bulk' },
  'entry.deleted': { kind: 'action', description: 'An entry was moved to the trash', data: 'entry, user, ip, bulk' },
  'media.uploaded': { kind: 'action', description: 'A file was added to the media library', data: 'media, user, ip' },
  'media.updated': { kind: 'action', description: 'A file or its details changed', data: 'id' },
  'media.deleted': { kind: 'action', description: 'A file was deleted', data: 'media, user, ip, usedIn, forced' },
  'user.created': { kind: 'action', description: 'An account was created', data: 'created, user, via, ip' },
  'user.login': { kind: 'action', description: 'Someone logged in', data: 'user, ip' },
  'user.deleted': { kind: 'action', description: 'An account was deleted and its content handed over', data: 'deleted, reassignedTo, user, ip' },
  'settings.updated': { kind: 'action', description: 'Site settings were changed or reset', data: 'keys, reset, user, ip' },
  'form.submitted': { kind: 'action', description: 'A visitor sent a form and it is not spam. A plugin can add its own action here', data: 'formId, formName, submissionId, page, data' },
  'theme.updated': { kind: 'action', description: 'The theme was changed', data: 'sections, user, ip' },
  'member.deleted': { kind: 'action', description: 'A visitor account was deleted', data: 'id, email, everything' },
} satisfies Record<keyof CoreActionMap, HookInfo>;

const filters = {
  'page.beforeSave': { kind: 'guard', description: 'Before a page or template is stored. Can change it or stop the save', data: 'value: title, contentJson; ctx: pageId, type, user, reason' },
  'entry.beforeSave': { kind: 'guard', description: 'Before an entry is stored. Can change it or stop the save', data: 'value: title, data, contentJson; ctx: entryId, type, user, reason' },
  'member.export': { kind: 'filter', description: 'Everything stored about a member, for the export', data: 'value: data; ctx: id, email' },
  'media.beforeUpload': { kind: 'guard', description: 'Before an uploaded file is stored. Can rename or refuse it', data: 'value: originalName, mimeType, size; ctx: user, replaces' },
  'page.head': { kind: 'filter', description: 'HTML added at the end of <head>', data: 'value: HTML; ctx: site, page, viewer' },
  'page.bodyStart': { kind: 'filter', description: 'HTML added at the start of <body>', data: 'value: HTML; ctx: site, page, viewer' },
  'page.bodyEnd': { kind: 'filter', description: 'HTML added at the end of <body>', data: 'value: HTML; ctx: site, page, viewer' },
  'content.query': { kind: 'filter', description: 'The query of a loop before it runs', data: 'value: query; ctx: site, page, viewer, item' },
  'menu.items': { kind: 'filter', description: 'The entries of a menu before it is shown. A plugin can add its own', data: 'value: items; ctx: site, page, viewer, menuId, menuName' },
  'page.html': { kind: 'filter', description: 'The whole document of a page', data: 'value: HTML; ctx: site, page, viewer' },
  'block.props': { kind: 'filter', description: 'The settings of an element before it is rendered. Synchronous', data: 'value: props; ctx: nodeId, type, render' },
  'block.html': { kind: 'filter', description: 'The HTML of an element. Synchronous', data: 'value: HTML; ctx: nodeId, type, render' },
  'route.request': { kind: 'filter', description: 'A request for the public site, before the page is looked up', data: 'value: decision; ctx: path, query, viewer' },
  'sitemap.entries': { kind: 'filter', description: 'The addresses of the sitemap', data: 'value: entries; ctx: site' },
  'text.translate': { kind: 'filter', description: 'A text PagePress writes on the site, for a language it does not know. Synchronous', data: 'value: text; ctx: language, english' },
  'content.translate': { kind: 'filter', description: 'The texts of a new translation. A translation service such as DeepL plugs in here', data: 'value: texts (may hold HTML); ctx: from, to' },
  'email.send': { kind: 'filter', description: 'An email before it is sent. Can change it, or send it with another service and set `handled`', data: 'value: to, subject, html, text, handled; ctx: template' },
} satisfies Record<keyof CoreFilterMap, HookInfo>;

export const CORE_HOOKS: readonly HookDefinition[] = Object.entries({ ...actions, ...filters })
  .map(([name, info]) => ({ name, ...info }));
