// A session that ends must not cost the page the user is on, or the request that noticed

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { PublicOnlyRoute } from './ProtectedRoute';
import { SessionExpiredDialog } from './SessionExpiredDialog';

const user = { id: '1', username: 'anna', email: 'anna@example.test', role: 'editor' as const };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** A server whose session is over until the next login */
function mockServer() {
  let loggedIn = false;
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).endsWith('/auth/login')) {
      loggedIn = true;
      return json(200, { success: true, data: { user } });
    }
    return loggedIn
      ? json(200, { success: true, data: { pages: ['mine'] } })
      : json(401, { success: false, error: 'Session expired or invalid' });
  });
}

beforeEach(() => {
  useAuthStore.setState({ user, isAuthenticated: true, isLoading: false, _initialCheckDone: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useAuthStore.getState().reset();
});

describe('session expired dialog', () => {
  it('repeats all waiting requests after one new login', async () => {
    const fetch = mockServer();
    render(<SessionExpiredDialog />);

    const requests = Promise.all([api.pages.list(), api.pages.list()]);
    fireEvent.change(await screen.findByLabelText('Password for anna'), { target: { value: 'secret' } });
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await expect(requests).resolves.toEqual([{ pages: ['mine'] }, { pages: ['mine'] }]);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('lets the requests fail when the user logs out instead', async () => {
    mockServer();
    render(<SessionExpiredDialog />);

    const request = api.pages.list();
    const failed = expect(request).rejects.toMatchObject({ status: 401 });
    fireEvent.click(await screen.findByRole('button', { name: 'Log out' }));

    await failed;
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});

it('keeps the login form while a wrong password is being checked', async () => {
  useAuthStore.setState({ user: null, isAuthenticated: false });
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(401, { success: false, error: 'Invalid credentials' }));
  render(<MemoryRouter><PublicOnlyRoute><input aria-label="name" defaultValue="" /></PublicOnlyRoute></MemoryRouter>);
  const field = screen.getByLabelText('name');

  const login = useAuthStore.getState().login('anna', 'wrong');
  expect(screen.getByLabelText('name')).toBe(field);
  await expect(login).rejects.toThrow('Invalid credentials');

  expect(screen.getByLabelText('name')).toBe(field);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
