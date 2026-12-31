import { contentPermission, type ContentAction, type Permission } from '@pagepress/types';
import { useAuthStore } from '@/stores/auth';

/** What the user may do with the entries of one content type */
export function useContentCan(type: string) {
  const permissions = useAuthStore((state) => state.user?.permissions);
  return (action: ContentAction) => !!permissions?.includes(contentPermission(type, action) as Permission);
}
