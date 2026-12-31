// The admin side of plugins: loading their scripts, what they may add, the error card, and the
// modules of the import map

import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getBlock, unregisterBlock } from '@pagepress/blocks';
import { useAuthStore } from '@/stores/auth';
import { sdk } from './host';
import reactShim from '../../public/shared/react.js?raw';
import sdkShim from '../../public/shared/sdk.js?raw';
import { startAdminPlugins } from './loader';
import { PluginBoundary } from './PluginBoundary';
import { EMPTY, mayUse, pluginPath, usePluginStore } from './store';

afterEach(() => {
  cleanup();
  usePluginStore.setState({ ...structuredClone(EMPTY), errors: {}, ready: false });
  useAuthStore.setState({ user: null });
});

const file = (id: string) => ({ id, name: id, version: '1.0.0', script: `/${id}.js`, style: null });

describe('loading', () => {
  it('takes what a plugin adds, and leaves out all of one that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await startAdminPlugins([file('good'), file('bad'), file('empty')], (url) => Promise.resolve(
      url === '/good.js' ? { default: { setup: (pp) => {
        pp.admin.addNavItem({ label: 'Good', page: '' });
        pp.blocks.register({ ...getBlock('Spacer')!, name: 'good/space' });
      } } }
        : url === '/bad.js' ? { default: { setup: (pp) => {
          pp.admin.addNavItem({ label: 'Half', page: '' });
          pp.blocks.register({ ...getBlock('Spacer')!, name: 'Spacer2' });
        } } }
          : {},
    ));
    const state = usePluginStore.getState();
    expect(state.navItems.map((item) => item.label)).toEqual(['Good']);
    expect(Object.keys(state.errors)).toEqual(['bad', 'empty']);
    expect(getBlock('good/space')).toBeDefined();
    expect(getBlock('Spacer2')).toBeUndefined();
    unregisterBlock('good/space');
  });

  it('builds addresses and checks permissions of a plugin', () => {
    expect(pluginPath('shop', '')).toBe('/ext/shop');
    expect(pluginPath('shop', '/orders')).toBe('/ext/shop/orders');
    expect(mayUse(['shop.manage'])({ pluginId: 'shop', permission: 'manage' })).toBe(true);
    expect(mayUse([])({ pluginId: 'shop', permission: 'pages.read' })).toBe(false);
    expect(mayUse(undefined)({ pluginId: 'shop' })).toBe(true);
  });
});

describe('the error card', () => {
  it('stands in the place of the plugin, with details and no more', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = () => { throw new Error('secret reason'); };
    render(<><PluginBoundary pluginId="x" pluginName="Extra"><Broken /></PluginBoundary><p>Still here</p></>);
    expect(screen.getByRole('alert').textContent).toContain('The plugin "Extra" failed here');
    expect(screen.getByText('Still here')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('alert').textContent).toContain('secret reason');
  });
});

describe('the modules of the import map', () => {
  const names = (source: string) => source.split('export const {')[1]!.split('}')[0]!
    .split(',').map((part: string) => part.trim()).filter(Boolean);

  it('give out what the admin hands to them', async () => {
    const react = await import('react');
    expect(names(reactShim).sort()).toEqual(Object.keys((react as unknown as { default: object }).default).filter((key) => !key.startsWith('__')).sort());
    expect(names(sdkShim).sort()).toEqual(Object.keys(sdk).sort());
  });
});
