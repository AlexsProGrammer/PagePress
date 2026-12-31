import type { Permission, SearchResult } from '@pagepress/types';

/** Where a search result leads: into the builder if the user may edit it, otherwise to its list */
export function resultPath(result: SearchResult, permissions: readonly Permission[] = []): string {
  const has = (...needed: Permission[]) => needed.every((permission) => permissions.includes(permission));
  const search = `search=${encodeURIComponent(result.title)}`;
  switch (result.kind) {
    case 'page': return has('pages.update') ? `/pages/${result.id}/edit` : `/pages?${search}`;
    case 'entry': {
      const type = result.type ?? 'post';
      return `/content/${type}/${result.id}`;
    }
    case 'template': return has('pages.update', 'templates.update') ? `/pages/${result.id}/edit` : `/templates?tab=page-templates`;
    case 'sectionTemplate': return `/templates?tab=section-templates&${search}`;
    case 'globalElement':
      return has('pages.read', 'templates.update') ? `/global-elements/${result.id}/edit` : `/templates?tab=global-elements`;
    case 'media': return `/media?search=${encodeURIComponent(result.detail ?? result.title)}`;
    case 'user': return `/users?${search}`;
  }
}
