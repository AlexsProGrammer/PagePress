// The script manager

import type { Script, ScriptError, ScriptInput, ScriptList, ScriptRevision } from '@pagepress/types';
import { fetchApi } from './client';

interface Saved {
  id: string;
  /** The server restarts to load a server script */
  restarting: boolean;
}

const body = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });

export const scriptsApi = {
  list: () => fetchApi<ScriptList>('/scripts'),
  get: (id: string) => fetchApi<{ script: Script; errors: ScriptError[] }>(`/scripts/${id}`),
  create: (input: ScriptInput) => fetchApi<Saved>('/scripts', body('POST', input)),
  update: (id: string, input: ScriptInput) => fetchApi<Saved>(`/scripts/${id}`, body('PUT', input)),
  setEnabled: (id: string, enabled: boolean) => fetchApi<Saved>(`/scripts/${id}/enabled`, body('PUT', { enabled })),
  reorder: (ids: string[]) => fetchApi(`/scripts/order`, body('PUT', { ids })),
  remove: (id: string) => fetchApi<{ restarting: boolean }>(`/scripts/${id}`, { method: 'DELETE' }),
  revisions: (id: string) => fetchApi<{ revisions: ScriptRevision[] }>(`/scripts/${id}/revisions`),
  test: (id: string, active: boolean) => fetchApi<{ testing: string[] }>(`/scripts/${id}/test`, body('POST', { active })),
  clearErrors: (id: string) => fetchApi(`/scripts/${id}/errors`, { method: 'DELETE' }),
};
