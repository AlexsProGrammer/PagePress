// PagePress v0.0.43 - 2026-12-31
// API: health

import { fetchApi } from './client';
import type { HealthResponse } from './types';

/**
 * Health check endpoints
 */
export const healthApi = {
  check: () => fetchApi<HealthResponse>('/health'),
};
