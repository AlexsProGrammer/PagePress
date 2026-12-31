// The Settings page sends what was changed, and shows errors where they are

import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { DEFAULT_SETTINGS, systemRolePermissions } from '@pagepress/types';
import { api } from '@/api';
import { useAuthStore } from '../stores/auth';
import { Settings } from './Settings';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(stored = DEFAULT_SETTINGS) {
  useAuthStore.setState({
    user: { id: '1', username: 'admin', email: 'a@example.test', role: 'admin', permissions: [...systemRolePermissions('admin')] },
  });
  vi.spyOn(api.settings, 'get').mockResolvedValue({ settings: stored });
  vi.spyOn(api.pages, 'list').mockResolvedValue({ pages: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  const update = vi.spyOn(api.settings, 'update').mockImplementation(async (changes) => (
    { settings: { ...stored, ...changes } }
  ));
  // The media picker loads with react-query
  const router = createMemoryRouter([{ path: '/', element: <Settings /> }]);
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  await screen.findByLabelText('Site Title');
  return update;
}

const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Settings', () => {
  it('has a save bar only while something is unsaved, and sends only the changes', async () => {
    const update = await open();
    expect(screen.queryByRole('button', { name: 'Save Settings' })).toBeNull();

    type('Site Title', 'Acme');
    save();

    await waitFor(() => expect(update).toHaveBeenCalledWith({ siteTitle: 'Acme' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save Settings' })).toBeNull());
  });

  it('jumps to an error on another tab', async () => {
    const update = await open();
    tab('Social');
    type('Facebook', 'not a url');
    tab('General');
    save();

    await screen.findByText('Enter a full address starting with https://');
    expect(screen.getByRole('tab', { name: 'Social' }).getAttribute('aria-selected')).toBe('true');
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ['Branding', 'Logo', 'Choose an uploaded file, or enter an address starting with https://'],
    ['Code', 'Google Analytics ID', 'Enter a measurement ID such as G-XXXXXXXXXX'],
  ])('explains a wrong value on the %s tab', async (name, label, message) => {
    await open();
    tab(name);
    type(label, 'http://example.com/logo.png');
    save();

    await screen.findByText(message);
  });

  it('stores a picked image without the domain', async () => {
    vi.spyOn(api.media, 'list').mockResolvedValue({
      media: [{
        id: 'm1', filename: 'logo.png', originalName: 'logo.png', title: null, url: '/uploads/logo.png',
        mimeType: 'image/png', kind: 'image', size: 1, width: 1, height: 1, altText: null, folderId: null,
        focalPoint: null, variants: [], uploadedBy: '1', createdAt: '',
      }],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    const update = await open();
    tab('Branding');
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose' })[0]!);
    fireEvent.click(await screen.findByRole('button', { name: /logo\.png/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    save();

    await waitFor(() => expect(update).toHaveBeenCalledWith({ logoUrl: '/uploads/logo.png' }));
  });

  it('can save while an untouched old value is invalid', async () => {
    const update = await open({ ...DEFAULT_SETTINGS, logoUrl: 'http://old.example/logo.png' });
    type('Site Title', 'Acme');
    save();

    await waitFor(() => expect(update).toHaveBeenCalledWith({ siteTitle: 'Acme' }));
  });
});
