// A menu entry for every content type made by hand or by a plugin. Posts have a fixed one

import { Box } from 'lucide-react';
import { contentPermission, type Permission } from '@pagepress/types';
import { useContentTypes } from '@/api/entries';
import { useAuthStore } from '@/stores/auth';
import type { NavigationEntry } from './navigation';

export const typePath = (slug: string) => (slug === 'post' ? '/posts' : `/content/${slug}`);

export function useContentNavigation(): NavigationEntry[] {
  const permissions = useAuthStore((state) => state.user?.permissions);
  const { data } = useContentTypes();
  return (data ?? [])
    .filter((type) => type.slug !== 'post' && permissions?.includes(contentPermission(type.slug, 'read') as Permission))
    .map((type, index) => ({
      id: `type-${type.slug}`, label: type.name, icon: Box, path: typePath(type.slug), group: 'content' as const, order: 21 + index / 100,
    }));
}
