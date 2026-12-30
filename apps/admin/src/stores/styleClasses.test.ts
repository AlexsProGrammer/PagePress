// The style class store: the one-time import of classes kept in the browser, and the debounced save

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { importMock, updateMock } = vi.hoisted(() => ({
  importMock: vi.fn(),
  updateMock: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    styleClasses: {
      import: importMock,
      update: updateMock,
      list: vi.fn(async () => ({ styleClasses: [] })),
      usage: vi.fn(async () => ({ usage: { pages: [], globalElements: [], total: 0 } })),
    },
  },
}));

import {
  LOCAL_CLASSES_KEY,
  importLocalStyleClasses,
  readLocalStyleClasses,
  useStyleClassStore,
} from './styleClasses';

const storedByOldVersion = JSON.stringify({
  state: {
    classes: [
      { name: 'Primary Button', label: 'Button', category: 'layout', styling: { layout: { display: 'flex' } } },
      { name: 'odd', category: 'unknown-category' },
      { name: '!!!' },
      { label: 'no name' },
    ],
  },
  version: 0,
});

beforeEach(() => {
  window.localStorage.clear();
  importMock.mockReset();
  updateMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('classes kept in the browser', () => {
  it('reads them in the current shape, with names that are valid and categories that exist', () => {
    window.localStorage.setItem(LOCAL_CLASSES_KEY, storedByOldVersion);

    expect(readLocalStyleClasses()).toEqual([
      { name: 'primary-button', label: 'Button', category: 'layout', styling: { advancedStyling: { layout: { display: 'flex' } } } },
      { name: 'odd', label: 'odd', category: 'custom', styling: { advancedStyling: {} } },
    ]);
  });

  it('removes them from the browser only after the import succeeded', async () => {
    window.localStorage.setItem(LOCAL_CLASSES_KEY, storedByOldVersion);
    importMock.mockResolvedValueOnce({ imported: [], skipped: ['odd'], count: 1 });

    const result = await importLocalStyleClasses();

    expect(importMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ count: 1, skipped: ['odd'] });
    expect(window.localStorage.getItem(LOCAL_CLASSES_KEY)).toBeNull();
  });

  it('keeps them in the browser when the import fails', async () => {
    window.localStorage.setItem(LOCAL_CLASSES_KEY, storedByOldVersion);
    importMock.mockRejectedValueOnce(new Error('offline'));

    expect(await importLocalStyleClasses()).toBeNull();
    expect(window.localStorage.getItem(LOCAL_CLASSES_KEY)).toBe(storedByOldVersion);
  });
});

describe('saving a class edit', () => {
  it('shows the change at once and saves it once, after the last change', async () => {
    vi.useFakeTimers();
    const cls = {
      id: 'a1', name: 'card', label: 'card', category: 'custom' as const,
      styling: {}, createdAt: '', updatedAt: '',
    };
    useStyleClassStore.setState({ classes: [cls] });
    updateMock.mockResolvedValue({ styleClass: cls });

    const store = useStyleClassStore.getState();
    store.setStyling('a1', { advancedStyling: { layout: { display: 'block' } } });
    store.setStyling('a1', { advancedStyling: { layout: { display: 'flex' } } });

    expect(useStyleClassStore.getState().classes[0]!.styling).toEqual({ advancedStyling: { layout: { display: 'flex' } } });
    expect(updateMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith('a1', { styling: { advancedStyling: { layout: { display: 'flex' } } } });
  });
});
