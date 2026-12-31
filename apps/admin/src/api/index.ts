// PagePress v0.0.43 - 2026-12-31
// The API client. One file per area; `api` puts them together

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
import type { DocumentKind, Page } from './types';

export * from './types';
export { ApiError, setOnUnauthorized } from './client';
export { usageFromError } from './media';

export const api = {
  health: healthApi,
  dashboard: dashboardApi,
  auth: authApi,
  pages: pagesApi,
  media: mediaApi,
  settings: settingsApi,
  theme: themeApi,
  templates: templatesApi,
  styleClasses: styleClassesApi,
  sectionTemplates: sectionTemplatesApi,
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
};

/** A global element in the shape the builder knows from pages */
export async function getDocument(kind: DocumentKind, id: string): Promise<Page> {
  if (kind === 'page') return (await api.pages.get(id)).page;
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
