// The hooks of the plugin SDK: order, waiting, changing values, stopping, errors, time limit, owners, types

import { describe, it, expect, vi } from 'vitest';
import { CORE_HOOKS, createHooks, HookAbort, type Hooks } from '@pagepress/plugin-sdk';
import type { SafeUser } from '@pagepress/types';
import type { RenderContext } from '../lib/render-context.js';

// A plugin's own hooks
declare module '@pagepress/plugin-sdk' {
  interface ActionMap {
    'test.ping': { depth: number };
  }
  interface FilterMap {
    'test.price': { value: number; ctx: { product: string } };
    'test.beforeOrder': { value: number; ctx: null };
  }
}

const quiet = () => ({ warn: vi.fn(), error: vi.fn() });
const setup = (options: Parameters<typeof createHooks>[0] = {}) => {
  const logger = quiet();
  return { hooks: createHooks({ logger, ...options }), logger };
};
const price = (hooks: Hooks, value = 1) => hooks.filters.apply('test.price', value, { product: 'x' });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('hooks', () => {
  it('runs lower priorities first, then in the order of registration, and waits for each', async () => {
    const { hooks } = setup();
    const order: string[] = [];
    hooks.actions.on('test.ping', () => { order.push('late'); }, { owner: 'a', priority: 20 });
    hooks.actions.on('test.ping', async () => { await sleep(10); order.push('first default'); }, { owner: 'a' });
    hooks.actions.on('test.ping', () => { order.push('second default'); }, { owner: 'b' });
    hooks.actions.on('test.ping', () => { order.push('early'); }, { owner: 'b', priority: 1 });

    await hooks.actions.emit('test.ping', { depth: 0 });

    expect(order).toEqual(['early', 'first default', 'second default', 'late']);
  });

  it('passes the value from filter to filter', async () => {
    const { hooks } = setup();
    hooks.filters.on('test.price', async (value) => value + 1, { owner: 'a' });
    hooks.filters.on('test.price', (value, ctx) => (ctx.product === 'x' ? value * 10 : value), { owner: 'b' });
    hooks.filters.on('test.price', () => undefined as unknown as number, { owner: 'c' });

    expect(await price(hooks)).toBe(20);
    expect(await price(createHooks(), 5)).toBe(5);
  });

  it('lets only a guard stop, with a reason', async () => {
    const { hooks, logger } = setup();
    hooks.filters.on('test.beforeOrder', () => { throw new HookAbort('Sold out'); }, { owner: 'shop' });
    hooks.filters.on('test.price', () => { throw new HookAbort('Not a guard'); }, { owner: 'shop' });

    await expect(hooks.filters.apply('test.beforeOrder', 1, null)).rejects.toThrow('Sold out');
    expect(await price(hooks)).toBe(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('logs a failing handler, goes on with the value from before and counts it for the owner', async () => {
    const { hooks, logger } = setup();
    hooks.filters.on('test.price', (value) => value + 1, { owner: 'good' });
    hooks.filters.on('test.price', () => { throw new Error('broken'); }, { owner: 'bad' });
    hooks.filters.on('test.price', (value) => value * 2, { owner: 'good' });
    const after = vi.fn();
    hooks.actions.on('test.ping', async () => { throw new Error('broken'); }, { owner: 'bad' });
    hooks.actions.on('test.ping', after, { owner: 'good' });

    expect(await price(hooks)).toBe(4);
    await expect(hooks.actions.emit('test.ping', { depth: 0 })).resolves.toBeUndefined();

    expect(after).toHaveBeenCalled();
    expect(hooks.errorCount('bad')).toBe(2);
    expect(hooks.errorCount('good')).toBe(0);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('"test.price": the handler of "bad"'), expect.any(Error));
  });

  it('skips a handler that takes too long, and names the hook and the owner', async () => {
    const { hooks, logger } = setup({ timeoutMs: 20 });
    hooks.filters.on('test.price', () => new Promise<number>(() => undefined), { owner: 'slow' });
    hooks.filters.on('test.price', (value) => value + 1, { owner: 'fast' });

    expect(await price(hooks)).toBe(2);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('"test.price": the handler of "slow"'));
    expect(hooks.errorCount('slow')).toBe(1);
  });

  it('stops a hook that triggers itself more than 10 levels deep', async () => {
    const { hooks, logger } = setup();
    let runs = 0;
    hooks.actions.on('test.ping', async ({ depth }) => {
      runs += 1;
      await sleep(1);
      await hooks.actions.emit('test.ping', { depth: depth + 1 });
    }, { owner: 'loop' });

    await hooks.actions.emit('test.ping', { depth: 0 });
    expect(runs).toBe(10);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('more than 10 levels'));

    // Calls side by side are not nesting
    runs = 0;
    hooks.removeOwner('loop');
    hooks.actions.on('test.ping', async () => { runs += 1; await sleep(5); }, { owner: 'side' });
    await Promise.all(Array.from({ length: 30 }, () => hooks.actions.emit('test.ping', { depth: 0 })));
    expect(runs).toBe(30);
  });

  it('runs the block hooks without waiting, and refuses a promise from them', () => {
    const { hooks } = setup();
    hooks.filters.on('block.html', (html) => `<i>${html}</i>`, { owner: 'a' });
    hooks.filters.on('block.html', (async () => 'no') as unknown as (html: string) => string, { owner: 'b' });

    expect(hooks.filters.applySync('block.html', 'x', { nodeId: 'n', type: 'Text', render: null })).toBe('<i>x</i>');
    expect(hooks.errorCount('b')).toBe(1);
  });

  it('removes everything of one owner', async () => {
    const { hooks } = setup();
    const action = vi.fn();
    hooks.actions.on('test.ping', action, { owner: 'gone' });
    hooks.filters.on('test.price', (value) => value + 1, { owner: 'gone' });
    hooks.filters.on('test.price', (value) => value * 3, { owner: 'stays' });
    const off = hooks.filters.on('test.price', (value) => value + 100, { owner: 'stays' });
    off();

    hooks.removeOwner('gone');

    await hooks.actions.emit('test.ping', { depth: 0 });
    expect(action).not.toHaveBeenCalled();
    expect(await price(hooks, 2)).toBe(6);
    expect(hooks.filters.has('test.price')).toBe(true);
    expect(hooks.actions.has('test.ping')).toBe(false);
  });

  it('lists every hook with kind, description and data, and those a plugin defines', () => {
    const { hooks } = setup();
    hooks.define('test.price', { kind: 'filter', description: 'The price', data: 'value; ctx: product' });

    const list = hooks.list();
    expect(list).toHaveLength(CORE_HOOKS.length + 1);
    for (const hook of list) expect(hook.description && hook.data && hook.kind).toBeTruthy();
    expect(list.filter((hook) => hook.kind === 'guard').map((hook) => hook.name))
      .toEqual(['page.beforeSave', 'entry.beforeSave', 'media.beforeUpload']);
  });

  it('does not compile with a wrong hook name or wrong data', () => {
    const hooks = createHooks();
    const owner = { owner: 'types' };
    // Never called: the type check of the build is the test
    const wrong = () => {
      // @ts-expect-error unknown action
      hooks.actions.on('page.publshed', () => undefined, owner);
      // @ts-expect-error unknown filter
      void hooks.filters.apply('page.htm', '', {} as RenderContext);
      // @ts-expect-error wrong payload
      void hooks.actions.emit('page.published', { page: 'x', user: {} as SafeUser });
      // @ts-expect-error the handler returns the wrong type
      hooks.filters.on('page.html', () => 5, owner);
      // @ts-expect-error a block hook cannot wait
      hooks.filters.on('block.html', async (html) => html, owner);
      // @ts-expect-error a block hook is applied with applySync
      void hooks.filters.apply('block.html', '', { nodeId: 'n', type: 'Text', render: null });
      // @ts-expect-error wrong value of a plugin's hook
      void hooks.filters.apply('test.price', 'x', { product: 'x' });
    };
    expect(wrong).toBeTypeOf('function');
  });
});
