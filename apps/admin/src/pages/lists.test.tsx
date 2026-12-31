// Lists keep their filters in the address, and an old answer never replaces a newer one

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { systemRolePermissions } from '@pagepress/types';
import { api, type Page, type PageListResponse } from '@/api';
import { useAuthStore } from '../stores/auth';
import { Pages } from './Pages';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const answer = (title: string): PageListResponse => ({
  pages: [{
    id: title, title, slug: 'a', path: '/a', published: false, isHomepage: false, type: 'page',
    authorId: '1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  } satisfies Page],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
});

function open(address: string) {
  useAuthStore.setState({
    user: { id: '1', username: 'admin', email: 'a@example.test', role: 'admin', permissions: [...systemRolePermissions('admin')] },
  });
  const router = createMemoryRouter(
    [{ path: '/pages', element: <Pages /> }, { path: '/pages/:id/edit', element: <p>Builder</p> }],
    { initialEntries: [address] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const searchField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Search pages' });

describe('page list', () => {
  it('keeps the filters when a page is opened and "Back" is pressed', async () => {
    const list = vi.spyOn(api.pages, 'list').mockResolvedValue(answer('Found'));
    const router = open('/pages?search=fo&status=draft');

    fireEvent.click(await screen.findByRole('link', { name: 'Found' }));
    await screen.findByText('Builder');
    await act(() => router.navigate(-1));

    expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Search pages' })).value).toBe('fo');
    expect(router.state.location.search).toBe('?search=fo&status=draft');
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'fo', published: false }), expect.anything());
  });

  it('waits for the typing to stop, and ignores the answer to an older search', async () => {
    const waiting = new Map<string, { resolve: (value: PageListResponse) => void; signal?: AbortSignal }>();
    const list = vi.spyOn(api.pages, 'list').mockImplementation((params, signal) => (
      new Promise((resolve) => waiting.set(params?.search ?? '', { resolve, signal }))
    ));
    const router = open('/pages');

    await waitFor(() => expect(waiting.has('')).toBe(true));
    fireEvent.change(searchField(), { target: { value: 'o' } });
    fireEvent.change(searchField(), { target: { value: 'ol' } });
    await waitFor(() => expect(waiting.has('ol')).toBe(true));
    expect(waiting.has('o')).toBe(false);

    fireEvent.change(searchField(), { target: { value: 'new' } });
    await waitFor(() => expect(waiting.has('new')).toBe(true));
    expect(waiting.get('ol')!.signal?.aborted).toBe(true);

    await act(async () => waiting.get('new')!.resolve(answer('Newer')));
    await act(async () => waiting.get('ol')!.resolve(answer('Older')));

    await screen.findByText('Newer');
    expect(screen.queryByText('Older')).toBeNull();
    expect(router.state.location.search).toBe('?search=new');
    expect(list).toHaveBeenCalledTimes(3);
  });
});
