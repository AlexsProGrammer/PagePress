// A viewer gets a read-only admin without dead buttons; an editor keeps the actions

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { systemRolePermissions, type UserRole } from '@pagepress/types';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { MediaPage } from './Media';
import { Pages } from './Pages';
import { CustomCodeTab } from '../components/builder/page/tabs/CustomCodeTab';
import { DEFAULT_PAGE_SETTINGS } from '../components/builder/global/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pagination = { page: 1, limit: 10, total: 0, totalPages: 0 };

function signIn(role: UserRole) {
  useAuthStore.setState({
    user: { id: '1', username: role, email: `${role}@example.test`, role, permissions: [...systemRolePermissions(role)] },
  });
}

describe.each([
  ['viewer' as const, false],
  ['editor' as const, true],
])('%s', (role, mayWrite) => {
  it(`${mayWrite ? 'sees' : 'does not see'} the create and upload buttons`, async () => {
    signIn(role);
    vi.spyOn(api.pages, 'list').mockResolvedValue({ pages: [], pagination });
    vi.spyOn(api.media, 'list').mockResolvedValue({ media: [], pagination });

    // The library reads its data with React Query, as it does in the app
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter><Pages /><MediaPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('No files uploaded yet.')).toBeTruthy());

    for (const name of ['Create Page', 'Upload File', 'Upload Your First File']) {
      expect(screen.queryByRole('button', { name }) !== null, name).toBe(mayWrite);
    }
  });
});

it.each([
  ['editor' as const, true],
  ['admin' as const, false],
])('code fields are read-only for %s: %s', (role, readOnly) => {
  signIn(role);
  render(<CustomCodeTab settings={DEFAULT_PAGE_SETTINGS} onUpdate={() => {}} />);

  for (const field of screen.getAllByRole<HTMLTextAreaElement>('textbox')) {
    expect(field.readOnly).toBe(readOnly);
  }
});
