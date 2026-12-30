// The delete dialog says what the user owns and hands it to the chosen user

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { DeleteUserDialog } from './DeleteUserDialog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const me = { id: 'me', username: 'boss', email: 'boss@example.test', role: 'admin' as const };
const anna = { id: 'anna', username: 'Anna', email: 'anna@example.test', role: 'editor' as const };

describe('DeleteUserDialog', () => {
  it('shows what the user owns and deletes with the caller as new owner', async () => {
    useAuthStore.setState({ user: me });
    vi.spyOn(api.users, 'get').mockResolvedValue({
      user: anna,
      content: { pages: 12, media: 40, sectionTemplates: 0, globalElements: 1, invites: 0 },
    });
    vi.spyOn(api.users, 'list').mockResolvedValue({
      users: [me, anna], pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
    const remove = vi.spyOn(api.users, 'delete').mockResolvedValue({ message: 'User deleted' });
    const onDeleted = vi.fn();

    render(<DeleteUserDialog user={anna} onClose={vi.fn()} onDeleted={onDeleted} />);
    await waitFor(() => expect(
      screen.getByText('Anna owns 12 pages, 40 files, and 1 global element. Hand them over to:'),
    ).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Delete User' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledWith('anna', 'me');
  });
});
