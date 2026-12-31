// PagePress v0.0.43 - 2026-12-31
// API: invites

import { fetchApi } from './client';
import type { Invite } from './types';

/**
 * Invite management endpoints
 */
export const invitesApi = {
  /** A new link for an open invite. The old one stops working */
  newLink: (id: string, send = false) =>
    fetchApi<{ token: string }>(`/invites/${encodeURIComponent(id)}/link`, { method: 'POST', body: JSON.stringify({ send }) }),

  list: () => fetchApi<{ invites: Invite[] }>('/invites'),

  create: (data: { email?: string; role?: string; roleId?: string | null; expiresInHours?: number; send?: boolean }) =>
    fetchApi<{ invite: Invite }>('/invites', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  validate: (token: string) =>
    fetchApi<{ invite: { email: string | null; role: string; expiresAt: string } }>(`/invites/validate/${token}`),

  delete: (id: string) =>
    fetchApi<{ message: string }>(`/invites/${id}`, {
      method: 'DELETE',
    }),
};
