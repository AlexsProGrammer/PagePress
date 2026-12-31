// PagePress v0.0.43 - 2026-12-31
// The API client. One file per area; `api` puts them together

import { contentTypesApi, entriesApi } from './entries';
import { healthApi } from './health';
import { dashboardApi } from './dashboard';
import { authApi } from './auth';
import { pagesApi } from './pages';
import { mediaApi } from './media';
import { settingsApi } from './settings';
import { themeApi } from './theme';
import { templatesApi } from './templates';
import { styleClassesApi } from './style-classes';
import { sectionTemplatesApi } from './section-templates';
import { startersApi } from './starters';
import { searchApi } from './search';
import { globalElementsApi } from './global-elements';
import { dynamicDataApi } from './dynamic-data';
import { usersApi } from './users';
import { rolesApi } from './roles';
import { invitesApi } from './invites';
import { activityLogsApi } from './activity-logs';
import { backupsApi } from './backups';
import { redirectsApi } from './redirects';
import { trashApi } from './trash';
import { pluginsApi } from './plugins';
import { scriptsApi } from './scripts';
import { emailApi } from './email';
import { queryApi } from './query';
import { menusApi } from './menus';
import { translationsApi } from './translations';
import { formsApi } from './forms';
import { accessApi, membersApi } from './members';
import { apiKeysApi, transferApi, webhooksApi } from './developers';
import type { DocumentKind, Page } from './types';

export * from './types';
export type { WordpressImport } from './developers';
export { ApiError, setOnUnauthorized } from './client';
export { usageFromError } from './media';

/** The endpoints for drafts and publishing of a document */
export function documentsOf(kind: DocumentKind) {
  return kind === 'global' ? api.globalElements : kind === 'entry' ? api.entries : api.pages;
}

export function kindOf(page: Pick<Page, 'type' | 'entry'>): DocumentKind {
  return page.type === 'global' ? 'global' : page.entry ? 'entry' : 'page';
}

export const api = {
  health: healthApi,
  dashboard: dashboardApi,
  auth: authApi,
  pages: pagesApi,
  entries: entriesApi,
  contentTypes: contentTypesApi,
  media: mediaApi,
  settings: settingsApi,
  theme: themeApi,
  templates: templatesApi,
  styleClasses: styleClassesApi,
  sectionTemplates: sectionTemplatesApi,
  starters: startersApi,
  search: searchApi,
  globalElements: globalElementsApi,
  dynamicData: dynamicDataApi,
  users: usersApi,
  roles: rolesApi,
  invites: invitesApi,
  activityLogs: activityLogsApi,
  backups: backupsApi,
  redirects: redirectsApi,
  trash: trashApi,
  plugins: pluginsApi,
  scripts: scriptsApi,
  email: emailApi,
  query: queryApi,
  menus: menusApi,
  translations: translationsApi,
  forms: formsApi,
  members: membersApi,
  access: accessApi,
  apiKeys: apiKeysApi,
  webhooks: webhooksApi,
  transfer: transferApi,
};

/** A global element in the shape the builder knows from pages */
export async function getDocument(kind: DocumentKind, id: string): Promise<Page> {
  if (kind === 'page') return (await api.pages.get(id)).page;
  if (kind === 'entry') return { ...(await api.entries.get(id)).entry, entry: true };
  const { globalElement: element } = await api.globalElements.get(id);
  return {
    ...element,
    type: 'global',
    slug: '',
    published: true,
    isHomepage: false,
    authorId: element.createdBy,
  };
}
