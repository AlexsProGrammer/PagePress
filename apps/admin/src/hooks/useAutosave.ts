// PagePress v0.0.27 - 2026-12-30
// When to save: shortly after the last change, one save at a time, retrying after errors.
// Knows nothing about React or Craft.js, so it can be tested with fake timers.

import { useState } from 'react';

export type AutosaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';

export interface AutosaveHandlers {
  /** Must read the content before its first `await`: that is what counts as saved */
  save: () => Promise<void>;
  onStatus?: (status: AutosaveStatus) => void;
  onError?: (error: unknown) => void;
  /** Whether trying again without a further change can help */
  canRetry?: (error: unknown) => boolean;
  /** Keep a local copy of the unsaved content */
  backup?: () => void;
  /** Everything is saved, the local copy is not needed any more */
  onClean?: () => void;
}

/** After the last change */
export const SAVE_DELAY_MS = 2_000;
/** After the first unsaved change, however long the user keeps editing */
export const MAX_SAVE_DELAY_MS = 15_000;
export const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];
export const BACKUP_DELAY_MS = 1_000;

export function createAutosave() {
  let handlers: AutosaveHandlers | null = null;
  let changeId = 0;
  let savedId = 0;
  let lastChangeAt = 0;
  /** First change that no save has picked up yet */
  let dirtySince: number | null = null;
  let running: Promise<boolean> | null = null;
  let paused = false;
  let failures = 0;
  let retryPending = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let backupTimer: ReturnType<typeof setTimeout> | undefined;

  const isDirty = () => changeId !== savedId;

  const clearSaveTimer = () => {
    clearTimeout(saveTimer);
    retryPending = false;
  };

  const clearBackupTimer = () => {
    clearTimeout(backupTimer);
    backupTimer = undefined;
  };

  const schedule = () => {
    clearSaveTimer();
    if (paused || !handlers || !isDirty()) return;
    const due = Math.min(lastChangeAt + SAVE_DELAY_MS, (dirtySince ?? lastChangeAt) + MAX_SAVE_DELAY_MS);
    saveTimer = setTimeout(() => void run(), Math.max(0, due - Date.now()));
  };

  const markClean = (target: AutosaveHandlers | null) => {
    clearBackupTimer();
    target?.onStatus?.('saved');
    target?.onClean?.();
  };

  async function attempt(target: AutosaveHandlers): Promise<boolean> {
    const id = changeId;
    dirtySince = null;
    target.onStatus?.('saving');
    try {
      await target.save();
    } catch (error) {
      running = null;
      failures += 1;
      target.onStatus?.('error');
      target.onError?.(error);
      // `onError` may have paused, after a conflict
      if (!paused && handlers === target && (target.canRetry?.(error) ?? true)) {
        const delay = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1];
        retryPending = true;
        saveTimer = setTimeout(() => void run(), delay);
      }
      return false;
    }

    running = null;
    failures = 0;
    savedId = Math.max(savedId, id);
    if (!isDirty()) {
      markClean(target);
    } else {
      target.onStatus?.('unsaved');
      if (handlers === target) schedule();
    }
    return true;
  }

  function run(): Promise<boolean> {
    if (running) return running;
    if (!isDirty()) return Promise.resolve(true);
    if (!handlers || paused) return Promise.resolve(false);
    clearSaveTimer();
    running = attempt(handlers);
    return running;
  }

  return {
    isDirty,

    /** Returns a function that disconnects and stops all timers */
    connect(next: AutosaveHandlers): () => void {
      handlers = next;
      savedId = changeId;
      failures = 0;
      paused = false;
      return () => {
        handlers = null;
        clearSaveTimer();
        clearBackupTimer();
      };
    },

    /** The content changed. Nothing is copied yet */
    change(): void {
      changeId += 1;
      lastChangeAt = Date.now();
      dirtySince ??= lastChangeAt;

      // Not restarted by further changes, so that typing cannot postpone it for ever
      backupTimer ??= setTimeout(() => {
        backupTimer = undefined;
        handlers?.backup?.();
      }, BACKUP_DELAY_MS);

      if (running) return;
      handlers?.onStatus?.(failures ? 'error' : 'unsaved');
      if (!retryPending) schedule();
    },

    /** Save now. Resolves with true once nothing is unsaved */
    async flush(): Promise<boolean> {
      while (isDirty()) {
        if (!(await run())) return false;
      }
      return true;
    },

    /** No saving until `resume`, while the content is being replaced or a conflict is open */
    pause(): void {
      paused = true;
      clearSaveTimer();
    },

    resume(): void {
      paused = false;
      if (!running) schedule();
    },

    /** The editor now shows what the server has */
    reset(): void {
      savedId = changeId;
      failures = 0;
      dirtySince = null;
      clearSaveTimer();
      markClean(handlers);
    },
  };
}

export type Autosave = ReturnType<typeof createAutosave>;

/** One controller for the lifetime of the component */
export function useAutosave(): Autosave {
  return useState(createAutosave)[0];
}
