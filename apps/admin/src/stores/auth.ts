// PagePress v0.0.28 - 2026-12-30
// Zustand auth store for managing authentication state

import { create } from 'zustand';
import { api, type User, ApiError, setOnUnauthorized, type RegisterOptions } from '@/api';
import { applyAdminLanguage, t } from '@/i18n';

/**
 * Auth store state
 */
interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;
  /** The session ended while the user was working. A dialog asks for the password */
  sessionExpired: boolean;
  /** False while there is no account at all: every address then leads to the setup */
  setupComplete: boolean;
  /** Flag to prevent multiple concurrent auth checks */
  _authCheckInProgress: boolean;
  /** Flag to track if initial auth check has been done */
  _initialCheckDone: boolean;
}

/**
 * Auth store actions
 */
interface AuthActions {
  /**
   * Check current authentication status
   */
  checkAuth: () => Promise<void>;

  /**
   * Read the signed-in user again, after their permissions may have changed
   */
  refreshUser: () => Promise<void>;
  
  /**
   * Login with email/username and password
   */
  login: (identifier: string, password: string) => Promise<void>;
  
  /**
   * Register a new account
   */
  register: (
    username: string, email: string, password: string,
    options?: RegisterOptions,
  ) => Promise<void>;

  /**
   * Log the same user in again after the session ended, and repeat the waiting requests
   */
  reauthenticate: (password: string) => Promise<void>;

  /**
   * Give up after the session ended: the waiting requests fail
   */
  abandonSession: () => void;
  
  /**
   * Logout current session
   */
  logout: () => Promise<void>;
  
  /**
   * Clear any error state
   */
  clearError: () => void;
  
  /**
   * Reset store to initial state
   */
  reset: () => void;
}

/**
 * Initial state
 */
const initialState: AuthState = {
  user: null,
  isLoading: true, // Start loading to check auth on mount
  isAuthenticated: false,
  error: null,
  sessionExpired: false,
  setupComplete: true,
  _authCheckInProgress: false,
  _initialCheckDone: false,
};

/**
 * Auth store combining state and actions
 */
export const useAuthStore = create<AuthState & AuthActions>((set, get) => {
  /** Shared by all requests that found the session ended */
  let waiting: Promise<boolean> | null = null;
  let settle: ((loggedIn: boolean) => void) | null = null;

  const stopWaiting = (loggedIn: boolean) => {
    set({ sessionExpired: false });
    settle?.(loggedIn);
    waiting = null;
    settle = null;
  };

  // The user stays on the page, so that nothing that is being edited gets lost
  setOnUnauthorized(() => {
    if (!get().isAuthenticated) return Promise.resolve(false);
    waiting ??= new Promise((resolve) => {
      settle = resolve;
      set({ sessionExpired: true });
    });
    return waiting;
  });

  return {
  ...initialState,
  
  checkAuth: async () => {
    const state = get();
    
    // Prevent multiple concurrent auth checks
    if (state._authCheckInProgress) {
      return;
    }
    
    // If initial check is done and we're authenticated, skip
    if (state._initialCheckDone && state.isAuthenticated) {
      return;
    }
    
    set({ isLoading: true, error: null, _authCheckInProgress: true });
    
    try {
      const response = await api.auth.me();
      applyAdminLanguage(response.user.adminLanguage);
      set({
        user: response.user,
        isAuthenticated: true,
        isLoading: false,
        _authCheckInProgress: false,
        _initialCheckDone: true,
      });
    } catch {
      // Not authenticated is not an error state. It may be a new installation; if the server
      // cannot tell, the login page reports what is wrong
      const setupComplete = await api.auth.setupStatus().then((status) => status.setupComplete).catch(() => true);
      set({
        setupComplete,
        user: null,
        isAuthenticated: false,
        isLoading: false,
        _authCheckInProgress: false,
        _initialCheckDone: true,
      });
    }
  },
  
  refreshUser: async () => {
    const { user } = await api.auth.me();
    set({ user });
  },

  login: async (identifier: string, password: string) => {
    set({ error: null });
    try {
      const response = await api.auth.login({ identifier, password });
      // The login answers without the language
      const { user: me } = await api.auth.me().catch(() => ({ user: response.user }));
      applyAdminLanguage(me.adminLanguage);
      set({
        user: response.user,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message || t('Login failed')
        : t('An unexpected error occurred');
      set({ error: message });
      throw error;
    }
  },
  
  register: async (username, email, password, options) => {
    set({ error: null });
    try {
      const response = await api.auth.register({ username, email, password, ...options });
      set({
        user: response.user,
        isAuthenticated: true,
        setupComplete: true,
        isLoading: false,
      });
    } catch (error) {
      const message = error instanceof ApiError
        ? error.message || t('Registration failed')
        : t('An unexpected error occurred');
      set({ error: message });
      throw error;
    }
  },

  reauthenticate: async (password) => {
    const { user } = get();
    if (!user) return;
    const response = await api.auth.login({ identifier: user.username, password });
    set({ user: response.user, isAuthenticated: true });
    stopWaiting(true);
  },

  abandonSession: () => {
    set({ user: null, isAuthenticated: false, isLoading: false, error: null });
    stopWaiting(false);
  },
  
  logout: async () => {
    set({ isLoading: true });
    try {
      await api.auth.logout();
    } catch {
      // Ignore logout errors, clear state anyway
    }
    set({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
    });
  },
  
  clearError: () => set({ error: null }),
  
  reset: () => set(initialState),
};
});
