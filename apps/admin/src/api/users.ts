// PagePress v0.0.43 - 2026-12-31
// API: users

import { useQuery } from '@tanstack/react-query';
import { fetchApi } from './client';
import type { User, UserContent, UserListResponse } from './types';

/**
 * Users management endpoints (admin only)
 */
export const usersApi = {
  list: (params?: { page?: number; limit?: number; search?: string }, signal?: AbortSignal) => {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set('page', params.page.toString());
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.search) searchParams.set('search', params.search);
    const query = searchParams.toString();
    return fetchApi<UserListResponse>(`/users${query ? `?${query}` : ''}`, { signal });
  },

  get: (id: string) => fetchApi<{ user: User; content: UserContent }>(`/users/${id}`),

  create: (data: { username: string; email: string; password: string; role?: string; roleId?: string | null }) =>
    fetchApi<{ user: User }>('/users', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: { username?: string; email?: string; role?: string; roleId?: string | null; password?: string }) =>
    fetchApi<{ user: User }>(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: string, reassignTo?: string) =>
    fetchApi<{ message: string }>(`/users/${id}`, {
      method: 'DELETE',
      ...(reassignTo ? { body: JSON.stringify({ reassignTo }) } : {}),
    }),

  unlock: (id: string) =>
    fetchApi<{ message: string }>(`/users/${id}/unlock`, {
      method: 'POST',
    }),
};

export const userKeys = { all: ['users'] as const };

/** The first 100 users, to choose one of them */
export function useAllUsers(enabled: boolean) {
  return useQuery({ queryKey: [...userKeys.all, 'choices'], queryFn: () => usersApi.list({ limit: 100 }), enabled });
}
