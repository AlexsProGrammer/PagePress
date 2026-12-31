// API: API keys, webhooks, and moving sites

import type {
  ApiKeyInput, ApiKeySummary, ConflictChoice, TransferPart, TransferReport, TransferResult, WebhookDelivery, WebhookInput, WebhookSummary,
} from '@pagepress/types';
import { ApiError, fetchApi, send, sendForm } from './client';

const body = (data: unknown) => ({ method: 'POST', body: JSON.stringify(data) });

export interface WordpressImport {
  id: string;
  status: 'running' | 'done' | 'failed';
  done: number;
  total: number;
  report: { created: Record<string, number>; skipped: number; notes: string[] };
  createdAt: string;
}

const form = (file: File, fields: Record<string, string> = {}) => {
  const data = new FormData();
  // Fields come before the file
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  data.set('file', file);
  return data;
};

export const apiKeysApi = {
  list: () => fetchApi<{ keys: ApiKeySummary[]; available: string[] }>('/api-keys'),
  create: (data: ApiKeyInput) => fetchApi<{ id: string; key: string }>('/api-keys', body(data)),
  delete: (id: string) => fetchApi<{ message: string }>(`/api-keys/${id}`, { method: 'DELETE' }),
};

export const webhooksApi = {
  list: () => fetchApi<{ webhooks: WebhookSummary[] }>('/webhooks'),
  create: (data: WebhookInput) => fetchApi<{ id: string; secret: string }>('/webhooks', body(data)),
  delete: (id: string) => fetchApi<{ message: string }>(`/webhooks/${id}`, { method: 'DELETE' }),
  update: (id: string, data: WebhookInput) => fetchApi<{ message: string }>(`/webhooks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deliveries: (id: string) => fetchApi<{ deliveries: WebhookDelivery[] }>(`/webhooks/${id}/deliveries`),
  resend: (id: string, delivery: string) => fetchApi<{ message: string }>(`/webhooks/${id}/deliveries/${delivery}/resend`, { method: 'POST' }),
};

export const transferApi = {
  /** The site file, to be saved by the browser */
  export: async (parts: TransferPart[]): Promise<Blob> => {
    const response = await send('/transfer/export', { ...body({ parts }), headers: { 'Content-Type': 'application/json' } }, 5 * 60_000);
    if (!response.ok) throw new ApiError(response.status, response.statusText, await response.json().catch(() => ({})) as Record<string, unknown>);
    return response.blob();
  },
  report: (file: File) => sendForm<TransferReport>('POST', '/transfer/report', form(file)),
  import: (file: File, conflicts: ConflictChoice, choices: Record<string, ConflictChoice>) =>
    sendForm<TransferResult>('POST', '/transfer/import', form(file, { conflicts, choices: JSON.stringify(choices) })),
  wordpress: (file: File) => sendForm<{ id: string }>('POST', '/transfer/wordpress', form(file)),
  wordpressList: () => fetchApi<{ imports: WordpressImport[] }>('/transfer/wordpress'),
};
