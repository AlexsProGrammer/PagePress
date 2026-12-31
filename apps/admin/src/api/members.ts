// API: visitor accounts, and who may see pages, entries and files

import type { Access, MemberGroup, MemberSettings, MemberStatus, MemberView } from '@pagepress/types';
import { fetchApi } from './client';

const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

export const membersApi = {
  list: (params: { search?: string; status?: MemberStatus; page?: number }) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.status) query.set('status', params.status);
    if (params.page) query.set('page', String(params.page));
    return fetchApi<{ members: MemberView[]; total: number; totalPages: number }>(`/members?${query}`);
  },
  settings: () => fetchApi<MemberSettings>('/members/settings'),
  saveSettings: (settings: MemberSettings) => fetchApi<MemberSettings>('/members/settings', json('PUT', settings)),
  groups: () => fetchApi<{ groups: MemberGroup[] }>('/members/groups'),
  createGroup: (name: string) => fetchApi<{ group: MemberGroup }>('/members/groups', json('POST', { name })),
  deleteGroup: (id: string) => fetchApi<null>(`/members/groups/${id}`, { method: 'DELETE' }),
  invite: (email: string, groups: string[]) => fetchApi<null>('/members/invite', json('POST', { email, groups })),
  update: (id: string, change: { status?: 'active' | 'blocked'; groups?: string[] }) =>
    fetchApi<{ member: MemberView }>(`/members/${id}`, json('PATCH', change)),
  export: (id: string) => fetchApi<Record<string, unknown>>(`/members/${id}/export`),
  delete: (id: string, everything: boolean) => fetchApi<null>(`/members/${id}?everything=${everything}`, { method: 'DELETE' }),
};

export const accessApi = {
  groups: () => fetchApi<{ groups: Array<{ id: string; name: string }> }>('/access-groups'),
  page: (id: string, access: Access | null) => fetchApi<unknown>(`/pages/${id}/access`, json('PUT', { access })),
  entry: (id: string, access: Access | null) => fetchApi<unknown>(`/entries/${id}/access`, json('PUT', { access })),
  media: (id: string, access: Access | null, force: boolean) =>
    fetchApi<unknown>(`/media/${id}${force ? '?force=true' : ''}`, json('PUT', { access })),
};
