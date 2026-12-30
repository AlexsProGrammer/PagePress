// PagePress v0.0.21 - 2026-12-30
// Permission checks for the UI. The server enforces them; this only hides what would fail.

import type { Permission } from '@pagepress/types';
import { useAuthStore } from '@/stores/auth';

/**
 * Returns whether the current user has every one of the permissions
 */
export function useCan(...permissions: [Permission, ...Permission[]]): boolean {
  return useAuthStore((state) => permissions.every((p) => state.user?.permissions?.includes(p) ?? false));
}
