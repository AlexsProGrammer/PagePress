// PagePress v0.0.43 - 2026-12-31
// API: auth

import { fetchApi } from './client';
import type { AuthResponse, MeResponse, RegisterOptions, SessionInfo, User } from './types';

/**
 * Authentication endpoints
 */
export const authApi = {
  /**
   * Register a new user
   */
  register: (data: { username: string; email: string; password: string } & RegisterOptions) =>
    fetchApi<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  
  /**
   * Login with email/username and password
   */
  login: (data: { identifier: string; password: string }) =>
    fetchApi<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  
  /**
   * Logout current session
   */
  logout: () =>
    fetchApi<{ message: string }>('/auth/logout', {
      method: 'POST',
    }),
  
  /**
   * Get current authenticated user
   */
  me: () => fetchApi<MeResponse>('/auth/me'),
  
  /**
   * Refresh session token
   */
  refresh: () =>
    fetchApi<{ message: string; expiresAt: string }>('/auth/refresh', {
      method: 'POST',
    }),

  /**
   * Check setup status (public)
   */
  setupStatus: () =>
    /** `setupToken` is only sent by a development server without any account */
    fetchApi<{ setupComplete: boolean; setupToken?: string }>('/auth/setup-status'),

  /**
   * Where the current user is logged in
   */
  sessions: () => fetchApi<{ sessions: SessionInfo[] }>('/auth/sessions'),

  endSession: (id: string) =>
    fetchApi<{ message: string }>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  endOtherSessions: () => fetchApi<{ ended: number }>('/auth/sessions', { method: 'DELETE' }),

  /**
   * Update current user profile
   */
  updateProfile: (data: { username?: string; email?: string; currentPassword?: string; newPassword?: string; adminLanguage?: string }) =>
    fetchApi<{ user: User; pendingEmail: string | null }>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  forgotPassword: (email: string) =>
    fetchApi<{ message: string }>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),

  resetPassword: (token: string, password: string) =>
    fetchApi<{ message: string }>('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) }),

  confirmEmail: (token: string) =>
    fetchApi<{ email: string }>('/auth/confirm-email', { method: 'POST', body: JSON.stringify({ token }) }),
};
