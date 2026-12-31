// API: messages sent with forms

import type { FormSettingsInput, FormSettingsView, FormSummary, Submission, SubmissionStatus } from '@pagepress/types';
import { API_BASE_URL, fetchApi, toQuery } from './client';

export const formKeys = {
  all: ['forms'] as const,
  list: ['forms', 'list'] as const,
  inbox: (formId: string, filter: object) => ['forms', 'inbox', formId, filter] as const,
  settings: ['forms', 'settings'] as const,
};

export interface InboxFilter {
  status?: SubmissionStatus;
  search?: string;
  page?: number;
}

const base = (formId: string) => `/forms/${encodeURIComponent(formId)}`;

export const formsApi = {
  list: () => fetchApi<{ forms: FormSummary[] }>('/forms'),
  inbox: (formId: string, filter: InboxFilter) =>
    fetchApi<{ submissions: Submission[]; total: number; perPage: number }>(`${base(formId)}/submissions${toQuery({ ...filter })}`),
  setStatus: (ids: string[], status: SubmissionStatus) =>
    fetchApi<{ changed: number }>('/forms/submissions/status', { method: 'PUT', body: JSON.stringify({ ids, status }) }),
  delete: (ids: string[]) =>
    fetchApi<{ deleted: number }>('/forms/submissions/delete', { method: 'POST', body: JSON.stringify({ ids }) }),
  /** Links, so that the browser downloads them with the session cookie */
  exportUrl: (formId: string, filter: InboxFilter) =>
    `${API_BASE_URL}${base(formId)}/export.csv${toQuery({ status: filter.status, search: filter.search })}`,
  fileUrl: (id: string, field: string) => `${API_BASE_URL}/forms/submissions/${id}/files/${encodeURIComponent(field)}`,
  privacySearch: (email: string) =>
    fetchApi<{ submissions: Submission[] }>('/forms/privacy/search', { method: 'POST', body: JSON.stringify({ email }) }),
  privacyDelete: (email: string) =>
    fetchApi<{ deleted: number }>('/forms/privacy/delete', { method: 'POST', body: JSON.stringify({ email }) }),
  settings: () => fetchApi<{ settings: FormSettingsView }>('/forms/settings'),
  saveSettings: (data: FormSettingsInput) =>
    fetchApi<{ settings: FormSettingsView }>('/forms/settings', { method: 'PUT', body: JSON.stringify(data) }),
};
