// Actions and filters. An action says that something happened. A filter gets a value and returns it.
// A guard is a filter of a `before…` hook, which may stop by throwing HookAbort.
// Lower priority runs first; with the same priority, the order of registration counts.

import { AsyncLocalStorage } from 'node:async_hooks';
import { CORE_HOOKS, type HookDefinition, type HookInfo } from './definitions.js';
import type {
  ActionHandler, ActionMap, ActionName, AsyncFilterName, FilterContext, FilterHandler, FilterName, FilterValue,
  SyncFilterName,
} from './types.js';

/** Thrown by a guard to stop what is about to happen. The message is shown to the user */
export class HookAbort extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'HookAbort';
  }
}

export interface HookLogger {
  warn: (message: string) => void;
  error: (message: string, error?: unknown) => void;
}

export interface HooksOptions {
  logger?: HookLogger;
  /** How long one handler may take */
  timeoutMs?: number;
  /** How often a hook may be running inside itself */
  maxDepth?: number;
}

export interface HandlerOptions {
  /** Who registered it, for example the ID of a plugin */
  owner: string;
  priority?: number;
}

interface Registration {
  handler: (...args: never[]) => unknown;
  owner: string;
  priority: number;
  stats: { calls: number; totalMs: number; maxMs: number };
}

/** One handler of a hook, for the overview */
export interface HandlerOverview {
  owner: string;
  priority: number;
  calls: number;
  averageMs: number;
  maxMs: number;
}

export interface HookError {
  hook: string;
  owner: string;
  message: string;
  at: string;
}

export interface HookOverview extends HookDefinition {
  handlers: HandlerOverview[];
  /** The last errors of this hook, newest first */
  errors: HookError[];
}

const KEPT_ERRORS = 5;

type Handlers = Map<string, Registration[]>;

const DEFAULT_PRIORITY = 10;

/** Only `before…` hooks can stop something */
const isGuard = (name: string) => /(^|\.)before[A-Z]/.test(name);

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null)?.then === 'function';

export function createHooks(options: HooksOptions = {}) {
  const logger: HookLogger = options.logger ?? {
    warn: (message) => console.warn(message),
    error: (message, error) => console.error(message, error),
  };
  const timeoutMs = options.timeoutMs ?? 5000;
  const maxDepth = options.maxDepth ?? 10;

  const actionHandlers: Handlers = new Map();
  const filterHandlers: Handlers = new Map();
  const definitions = new Map<string, HookDefinition>(CORE_HOOKS.map((hook) => [hook.name, hook]));
  const errors = new Map<string, number>();
  const lastErrors = new Map<string, HookError[]>();
  const listeners = new Set<(owner: string, error: unknown) => void>();
  const running = new AsyncLocalStorage<ReadonlyMap<string, number>>();

  function register(map: Handlers, name: string, handler: Registration['handler'], { owner, priority }: HandlerOptions) {
    const registration: Registration = {
      handler, owner, priority: priority ?? DEFAULT_PRIORITY, stats: { calls: 0, totalMs: 0, maxMs: 0 },
    };
    // A new array, so that a running hook keeps the list it started with. The sort is stable
    map.set(name, [...(map.get(name) ?? []), registration].sort((a, b) => a.priority - b.priority));
    return () => {
      map.set(name, (map.get(name) ?? []).filter((entry) => entry !== registration));
    };
  }

  function timed(stats: Registration['stats'], started: number): void {
    const took = performance.now() - started;
    stats.calls++;
    stats.totalMs += took;
    stats.maxMs = Math.max(stats.maxMs, took);
  }

  function failed(name: string, owner: string, error: unknown): void {
    const entry = { hook: name, owner, message: error instanceof Error ? error.message : String(error), at: new Date().toISOString() };
    lastErrors.set(name, [entry, ...(lastErrors.get(name) ?? [])].slice(0, KEPT_ERRORS));
    errors.set(owner, (errors.get(owner) ?? 0) + 1);
    logger.error(`Hook "${name}": the handler of "${owner}" failed: ${String(error)}`, error);
    for (const listener of listeners) listener(owner, error);
  }

  /** Run with one more level of this hook, unless it already runs inside itself too often */
  function nested<T>(name: string, run: () => T, stopped: T): T {
    const levels = running.getStore();
    const depth = levels?.get(name) ?? 0;
    if (depth >= maxDepth) {
      logger.error(`Hook "${name}" was stopped: it triggered itself more than ${maxDepth} levels deep`);
      return stopped;
    }
    return running.run(new Map(levels).set(name, depth + 1), run);
  }

  async function withLimit(name: string, owner: string, result: PromiseLike<unknown>): Promise<unknown> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        logger.warn(`Hook "${name}": the handler of "${owner}" took longer than ${timeoutMs} ms and was skipped`);
        reject(new Error(`timed out after ${timeoutMs} ms`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([result, limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  const actions = {
    on<N extends ActionName>(name: N, handler: ActionHandler<N>, handlerOptions: HandlerOptions): () => void {
      return register(actionHandlers, name, handler, handlerOptions);
    },

    has(name: ActionName): boolean {
      return (actionHandlers.get(name)?.length ?? 0) > 0;
    },

    /** Never throws: an error of a handler does not stop the main action */
    async emit<N extends ActionName>(name: N, payload: ActionMap[N]): Promise<void> {
      const list = actionHandlers.get(name);
      if (!list?.length) return;
      await nested(name, async () => {
        for (const { handler, owner, stats } of list) {
          const started = performance.now();
          try {
            const result = (handler as ActionHandler<N>)(payload);
            if (isThenable(result)) await withLimit(name, owner, result);
          } catch (error) {
            failed(name, owner, error);
          } finally {
            timed(stats, started);
          }
        }
      }, Promise.resolve());
    },
  };

  const filters = {
    on<N extends FilterName>(name: N, handler: FilterHandler<N>, handlerOptions: HandlerOptions): () => void {
      return register(filterHandlers, name, handler as Registration['handler'], handlerOptions);
    },

    has(name: FilterName): boolean {
      return (filterHandlers.get(name)?.length ?? 0) > 0;
    },

    /** A handler that fails or returns nothing leaves the value as it was. Guards may throw HookAbort */
    async apply<N extends AsyncFilterName>(name: N, value: FilterValue<N>, ctx: FilterContext<N>): Promise<FilterValue<N>> {
      const list = filterHandlers.get(name);
      if (!list?.length) return value;
      return nested(name, async () => {
        let current = value;
        for (const { handler, owner, stats } of list) {
          const started = performance.now();
          try {
            let result = (handler as (v: unknown, c: unknown) => unknown)(current, ctx);
            if (isThenable(result)) result = await withLimit(name, owner, result);
            if (result !== undefined) current = result as FilterValue<N>;
          } catch (error) {
            if (error instanceof HookAbort && isGuard(name)) throw error;
            failed(name, owner, error);
          } finally {
            timed(stats, started);
          }
        }
        return current;
      }, Promise.resolve(value));
    },

    /** For the hooks that run while HTML is built */
    applySync<N extends SyncFilterName>(name: N, value: FilterValue<N>, ctx: FilterContext<N>): FilterValue<N> {
      const list = filterHandlers.get(name);
      if (!list?.length) return value;
      return nested(name, () => {
        let current = value;
        for (const { handler, owner, stats } of list) {
          const started = performance.now();
          try {
            const result = (handler as (v: unknown, c: unknown) => unknown)(current, ctx);
            if (isThenable(result)) {
              void Promise.resolve(result).catch(() => undefined);
              throw new Error('this hook is synchronous, the handler must not return a promise');
            }
            if (result !== undefined) current = result as FilterValue<N>;
          } catch (error) {
            failed(name, owner, error);
          } finally {
            timed(stats, started);
          }
        }
        return current;
      }, value);
    },
  };

  return {
    actions,
    filters,

    /** Describe a hook of your own, so that it shows up in the overview */
    define(name: ActionName | FilterName, info: HookInfo): void {
      definitions.set(name, { name, ...info });
    },

    /** Every known hook */
    list(): HookDefinition[] {
      return [...definitions.values()];
    },

    /** Every hook with who listens to it, how long that takes and what failed lately */
    overview(): HookOverview[] {
      const names = new Set([...definitions.keys(), ...actionHandlers.keys(), ...filterHandlers.keys()]);
      return [...names].sort().map((name) => ({
        ...(definitions.get(name) ?? { name, kind: actionHandlers.has(name) ? 'action' : 'filter', description: '', data: '' }),
        handlers: [...(actionHandlers.get(name) ?? []), ...(filterHandlers.get(name) ?? [])].map(({ owner, priority, stats }) => ({
          owner, priority, calls: stats.calls,
          averageMs: stats.calls ? stats.totalMs / stats.calls : 0, maxMs: stats.maxMs,
        })),
        errors: lastErrors.get(name) ?? [],
      }));
    },

    /** Take away everything an owner registered */
    removeOwner(owner: string): void {
      for (const map of [actionHandlers, filterHandlers]) {
        for (const [name, list] of map) map.set(name, list.filter((entry) => entry.owner !== owner));
      }
      errors.delete(owner);
    },

    /** Hear of every handler that fails or runs too long. Returns a function that stops listening */
    onFailure(listener: (owner: string, error: unknown) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** How often handlers of an owner failed or ran too long */
    errorCount(owner: string): number {
      return errors.get(owner) ?? 0;
    },
  };
}

export type Hooks = ReturnType<typeof createHooks>;
