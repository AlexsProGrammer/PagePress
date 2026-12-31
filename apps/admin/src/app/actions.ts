// The actions of the "New" menu and of the command palette

import { FilePlus2, Newspaper, Upload, UserPlus, type LucideIcon } from 'lucide-react';
import type { Permission } from '@pagepress/types';
import { t } from '@/i18n';

export interface AdminAction {
  id: string;
  label: string;
  icon: LucideIcon;
  path: string;
  permission: Permission;
}

/** `?new` opens the dialog that creates the thing */
export const NEW_ACTIONS: readonly AdminAction[] = [
  { id: 'new-page', label: t('New page'), icon: FilePlus2, path: '/pages?new=1', permission: 'pages.create' },
  { id: 'new-post', label: t('New post'), icon: Newspaper, path: '/posts?new=1', permission: 'content.post.create' },
  { id: 'upload', label: t('Upload media'), icon: Upload, path: '/media', permission: 'media.create' },
  { id: 'new-user', label: t('New user'), icon: UserPlus, path: '/users?new=1', permission: 'users.create' },
];
