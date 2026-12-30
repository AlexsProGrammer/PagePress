import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosave, type AutosaveHandlers, type AutosaveStatus } from './useAutosave';

/** A server whose answers the test gives by hand */
function setup(handlers: Partial<AutosaveHandlers> = {}) {
  const autosave = createAutosave();
  let content = '';
  const sent: string[] = [];
  const statuses: AutosaveStatus[] = [];
  let answer: { resolve: () => void; reject: (error: Error) => void };

  const save = vi.fn(async () => {
    sent.push(content);
    await new Promise<void>((resolve, reject) => { answer = { resolve, reject }; });
  });
  const backup = vi.fn();
  const onClean = vi.fn();
  const disconnect = autosave.connect({
    save, backup, onClean, onStatus: (status) => statuses.push(status), ...handlers,
  });

  return {
    autosave, save, backup, onClean, sent, statuses, disconnect,
    type: (text: string) => { content += text; autosave.change(); },
    succeed: async () => { answer.resolve(); await vi.advanceTimersByTimeAsync(0); },
    fail: async (error = new Error('offline')) => { answer.reject(error); await vi.advanceTimersByTimeAsync(0); },
    wait: (ms: number) => vi.advanceTimersByTimeAsync(ms),
    status: () => statuses.at(-1),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('autosave', () => {
  it('saves 2 seconds after the last change', async () => {
    const t = setup();
    t.type('a');
    await t.wait(1500);
    t.type('b');
    await t.wait(1999);
    expect(t.save).not.toHaveBeenCalled();
    await t.wait(1);
    expect(t.sent).toEqual(['ab']);
  });

  it('saves after 15 seconds at the latest, while the changes go on', async () => {
    const t = setup();
    for (let i = 0; i < 15; i++) {
      t.type('x');
      await t.wait(1000);
    }
    expect(t.save).toHaveBeenCalledTimes(1);
  });

  it('sends nothing without a change', async () => {
    const t = setup();
    await t.wait(60_000);
    expect(await t.autosave.flush()).toBe(true);
    expect(t.save).not.toHaveBeenCalled();
  });

  it('saves an edit made during a running save afterwards, and says "saved" only then', async () => {
    const t = setup();
    t.type('a');
    await t.wait(2000);
    t.type('b');
    await t.wait(5000);
    expect(t.save).toHaveBeenCalledTimes(1);

    // The second edit has waited long enough, so its save starts right away
    await t.succeed();
    expect(t.statuses).toContain('unsaved');
    expect(t.sent).toEqual(['a', 'ab']);
    expect(t.statuses).not.toContain('saved');

    await t.succeed();
    expect(t.status()).toBe('saved');
  });

  it('retries after 2, 5, 15 and 30 seconds, then every 30', async () => {
    const t = setup();
    t.type('a');
    await t.wait(2000);
    for (const [index, delay] of [2000, 5000, 15_000, 30_000, 30_000].entries()) {
      await t.fail();
      expect(t.status()).toBe('error');
      await t.wait(delay - 1);
      expect(t.save).toHaveBeenCalledTimes(index + 1);
      await t.wait(1);
      expect(t.save).toHaveBeenCalledTimes(index + 2);
    }
    await t.succeed();
    expect(t.status()).toBe('saved');
  });

  it('keeps showing the error, and the retry time, while the user goes on editing', async () => {
    const t = setup();
    t.type('a');
    await t.wait(2000);
    await t.fail();
    await t.wait(1000);
    t.type('b');
    expect(t.status()).toBe('error');
    await t.wait(1000);
    expect(t.sent).toEqual(['a', 'ab']);
  });

  it('does not retry a refused save until something changes', async () => {
    const t = setup({ canRetry: () => false });
    t.type('a');
    await t.wait(2000);
    await t.fail();
    await t.wait(120_000);
    expect(t.save).toHaveBeenCalledTimes(1);
    t.type('b');
    await t.wait(2000);
    expect(t.save).toHaveBeenCalledTimes(2);
  });

  it('flush skips the waiting time and waits for a running save', async () => {
    const t = setup();
    t.type('a');
    const first = t.autosave.flush();
    expect(t.sent).toEqual(['a']);

    t.type('b');
    const second = t.autosave.flush();
    expect(t.save).toHaveBeenCalledTimes(1);
    await t.succeed();
    expect(t.sent).toEqual(['a', 'ab']);
    await t.succeed();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
  });

  it('flush reports a failure', async () => {
    const t = setup();
    t.type('a');
    const result = t.autosave.flush();
    await t.fail();
    expect(await result).toBe(false);
  });

  it('saves nothing while paused', async () => {
    const t = setup();
    t.autosave.pause();
    t.type('a');
    await t.wait(60_000);
    expect(await t.autosave.flush()).toBe(false);
    expect(t.save).not.toHaveBeenCalled();
    t.autosave.resume();
    await t.wait(0);
    expect(t.sent).toEqual(['a']);
  });

  it('keeps a local copy until everything is saved', async () => {
    const t = setup();
    t.type('a');
    await t.wait(1000);
    expect(t.backup).toHaveBeenCalledTimes(1);
    expect(t.onClean).not.toHaveBeenCalled();
    await t.wait(1000);
    await t.succeed();
    expect(t.onClean).toHaveBeenCalledTimes(1);
  });

  it('stops its timers when disconnected', async () => {
    const t = setup();
    t.type('a');
    t.disconnect();
    await t.wait(60_000);
    expect(t.save).not.toHaveBeenCalled();
    expect(t.backup).not.toHaveBeenCalled();
  });
});
