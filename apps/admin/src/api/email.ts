// Email setup, templates, log and failed jobs (super admins)

import type { EmailLogEntry, EmailTemplateName, EmailText, FailedJob, SmtpInput, SmtpView } from '@pagepress/types';
import { fetchApi } from './client';

interface Server {
  smtp: SmtpView;
  delivery: 'smtp' | 'capture';
}

const body = (method: string, data: unknown): RequestInit => ({ method, body: JSON.stringify(data) });
type Texts = { templates: Record<EmailTemplateName, EmailText> };

export const emailApi = {
  server: () => fetchApi<Server>('/email/settings'),
  saveServer: (smtp: SmtpInput) => fetchApi<Server>('/email/settings', body('PUT', smtp)),
  test: (to: string) => fetchApi<{ status: string }>('/email/test', body('POST', { to })),
  templates: () => fetchApi<Texts>('/email/templates'),
  saveTemplate: (name: EmailTemplateName, text: EmailText) => fetchApi<Texts>(`/email/templates/${name}`, body('PUT', text)),
  resetTemplate: (name: EmailTemplateName) => fetchApi<Texts>(`/email/templates/${name}`, { method: 'DELETE' }),
  preview: (name: EmailTemplateName, text: EmailText) =>
    fetchApi<{ subject: string; html: string; text: string }>(`/email/templates/${name}/preview`, body('POST', text)),
  log: () => fetchApi<{ entries: EmailLogEntry[] }>('/email/log'),
  content: (id: string) => fetchApi<{ html: string; text: string }>(`/email/log/${id}`),
  jobs: () => fetchApi<{ jobs: FailedJob[] }>('/email/jobs'),
  retryJob: (id: string) => fetchApi(`/email/jobs/${id}/retry`, { method: 'POST' }),
  dismissJob: (id: string) => fetchApi(`/email/jobs/${id}`, { method: 'DELETE' }),
};
