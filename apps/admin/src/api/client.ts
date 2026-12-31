import { t } from '@/i18n';

// PagePress v0.0.43 - 2026-12-31
// API client for communicating with the backend — retries after a new login, timeout, abort



/**
 * Base API URL - In development, use the Vite proxy to avoid CORS/cookie issues
 * The proxy is configured in vite.config.ts to forward /api/* to localhost:3000
 */
export const API_BASE_URL = import.meta.env.VITE_API_URL || '/pp-admin/api';

/**
 * Default request timeout in milliseconds
 */
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * API Error class for handling API errors
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public statusText: string,
    public data?: Record<string, unknown>
  ) {
    super((data?.error as string) || (data?.message as string) || statusText);
    this.name = 'ApiError';
  }
}

/**
 * Called when a request finds the session ended. Resolves with true once the user has
 * logged in again, so that the request can be repeated. Set by the auth store.
 */
let onUnauthorized: (() => Promise<boolean>) | null = null;

export function setOnUnauthorized(cb: (() => Promise<boolean>) | null): void {
  onUnauthorized = cb;
}

/** For these a 401 is the answer, not the end of a session */
const NO_LOGIN_PROMPT = ['/auth/login', '/auth/register', '/auth/logout', '/auth/me'];

/**
 * One request with its own timeout. After a 401 it waits for a new login and is sent once more
 */
export async function send(endpoint: string, options: RequestInit, timeoutMs: number): Promise<Response> {
  const attempt = async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        credentials: 'include',
        signal: options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const response = await attempt();
  if (response.status !== 401 || NO_LOGIN_PROMPT.includes(endpoint)) return response;
  return (await onUnauthorized?.()) ? attempt() : response;
}

/**
 * Unwrap the `{ success, data }` envelope. If the response contains a
 * `success: true` wrapper, return `data`; otherwise return the raw body.
 * This provides backward compatibility during the migration.
 */
function unwrapResponse<T>(body: Record<string, unknown>): T {
  if (body.success === true && 'data' in body) {
    return body.data as T;
  }
  return body as T;
}

async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;

  if (!response.ok) {
    throw new ApiError(response.status, response.statusText, data);
  }

  return unwrapResponse<T>(data);
}

/**
 * Fetch wrapper with default options for API calls
 */
export async function fetchApi<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  // Only set Content-Type for requests with a body
  const headers: HeadersInit = options.body
    ? { 'Content-Type': 'application/json', ...options.headers }
    : { ...options.headers };

  return readResponse<T>(await send(endpoint, { ...options, headers }, DEFAULT_TIMEOUT_MS));
}

/**
 * Fetch wrapper for multipart form data (file uploads)
 */
export async function fetchApiFormData<T>(
  endpoint: string,
  formData: FormData
): Promise<T> {
  // Double for uploads
  return readResponse<T>(await send(endpoint, { method: 'POST', body: formData }, DEFAULT_TIMEOUT_MS * 2));
}

/**
 * A form sent with progress reports, for uploads. A 401 waits for a new login and is sent once more
 */
export function sendForm<T>(
  method: 'POST' | 'PUT',
  endpoint: string,
  formData: FormData,
  onProgress?: (fraction: number) => void,
  retried = false,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_BASE_URL}${endpoint}`);
    xhr.withCredentials = true;
    xhr.timeout = DEFAULT_TIMEOUT_MS * 2;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      const data = (() => {
        try {
          return JSON.parse(xhr.responseText) as Record<string, unknown>;
        } catch {
          return {};
        }
      })();
      if (xhr.status === 401 && !retried && !NO_LOGIN_PROMPT.includes(endpoint) && onUnauthorized) {
        // Wait for a new login, then send the same form once more
        onUnauthorized().then((again) => {
          if (!again) return reject(new ApiError(401, xhr.statusText, data));
          return sendForm<T>(method, endpoint, formData, onProgress, true).then(resolve, reject);
        }, reject);
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(unwrapResponse<T>(data));
      else reject(new ApiError(xhr.status, xhr.statusText, data));
    };
    xhr.onerror = () => reject(new ApiError(0, t('Network error'), { error: t('The upload failed. Check the connection and try again') }));
    xhr.ontimeout = () => reject(new ApiError(0, 'Timeout', { error: t('The upload took too long. Try a smaller file') }));
    xhr.send(formData);
  });
}

/** `?a=1&b=2` of the values that are set */
export function toQuery(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}
