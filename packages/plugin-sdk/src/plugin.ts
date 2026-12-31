// What a plugin is: `export default definePlugin({ setup(pp) { … } })` in dist/server.js.
//
// A plugin runs inside the server with full rights. Nothing here is a sandbox.
// A plugin folder cannot import packages of the server, so `pp.libs` hands them over

import type { BlockDefinition } from '@pagepress/blocks';
import type { ContentTypeInput, SafeUser } from '@pagepress/types';
import type { HookInfo } from './definitions.js';
import type { HandlerOptions } from './hooks.js';
import type {
  ActionHandler, ActionMap, ActionName, AsyncFilterName, FilterContext, FilterHandler, FilterName, FilterValue,
  SyncFilterName,
} from './types.js';

export type PluginHandlerOptions = Omit<HandlerOptions, 'owner'>;

export type RouteMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Anything with `parse`, such as a Zod schema */
export interface Schema<T = unknown> {
  parse: (value: unknown) => T;
}

export interface PluginRequest {
  /** Checked by `body` of the route */
  body: unknown;
  query: unknown;
  params: Record<string, string>;
  /** Null on a public route without a session */
  user: SafeUser | null;
  ip: string;
}

export type PluginRoute = {
  method: RouteMethod;
  /** Under /pp-admin/api/x/<id>, such as `/reviews/:reviewId` */
  path: string;
  /** Checks the body. Needed for POST, PUT and PATCH */
  body?: Schema;
  /** The answer goes into `data` */
  handler: (request: PluginRequest) => unknown;
} & (
  /** A core permission, such as `pages.read`, or one of this plugin, such as `moderate` */
  | { permission: string; public?: never }
  /** Anyone may call it, also without a session */
  | { public: true; permission?: never }
);

export interface PluginJobOptions {
  /** `hourly`, `daily` or five cron fields, in the time zone of the site. Without it, the job runs when added */
  schedule?: string;
}

export interface PluginJobAddOptions {
  runAt?: Date;
  /** Adding a waiting job with the same key replaces it */
  uniqueKey?: string;
}

export interface PluginLogger {
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string, error?: unknown) => void;
}

export interface PluginContext {
  id: string;
  version: string;
  log: PluginLogger;
  actions: {
    on: <N extends ActionName>(name: N, handler: ActionHandler<N>, options?: PluginHandlerOptions) => () => void;
    emit: <N extends ActionName>(name: N, payload: ActionMap[N]) => Promise<void>;
  };
  filters: {
    on: <N extends FilterName>(name: N, handler: FilterHandler<N>, options?: PluginHandlerOptions) => () => void;
    apply: <N extends AsyncFilterName>(name: N, value: FilterValue<N>, ctx: FilterContext<N>) => Promise<FilterValue<N>>;
    applySync: <N extends SyncFilterName>(name: N, value: FilterValue<N>, ctx: FilterContext<N>) => FilterValue<N>;
  };
  /** Describe hooks of your own */
  hooks: { define: (name: ActionName | FilterName, info: HookInfo) => void };
  /** The name of a block starts with the ID of the plugin: `reviews/list` */
  blocks: { register: (block: BlockDefinition) => void };
  routes: { add: (route: PluginRoute) => void };
  /** Content types of the plugin. Its fields cannot be removed by users, who may add their own */
  content: { defineType: (type: ContentTypeInput) => void };
  db: {
    /** The Drizzle database of the server */
    orm: unknown;
    /** Every table of the plugin starts with this */
    prefix: string;
    table: (name: string) => string;
  };
  settings: {
    define: (schema: Schema) => void;
    get: () => Promise<Record<string, unknown>>;
    set: (values: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
  /** Shown on the Roles page as `<id>.<name>` */
  permissions: { add: (permissions: ReadonlyArray<{ name: string; label: string }>) => void };
  services: {
    provide: (service: unknown) => void;
    /** Undefined when that plugin is not active */
    get: <T = unknown>(pluginId: string) => T | undefined;
  };
  /**
   * Work that runs later, kept across restarts. A job may run twice after a crash, so write it so
   * that this does no harm. Names are local to the plugin
   */
  jobs: {
    define: (name: string, handler: (payload: unknown) => unknown, options?: PluginJobOptions) => void;
    add: (name: string, payload?: unknown, options?: PluginJobAddOptions) => Promise<void>;
  };
  /** Sent as a job, with the layout of the site. Lines of `text` become paragraphs */
  email: {
    send: (message: { to: string; subject: string; text: string }) => Promise<void>;
  };
  /** The server's copies of the packages a plugin needs */
  libs: {
    react: unknown;
    z: unknown;
    drizzle: unknown;
    sqlite: unknown;
  };
}

/** `setup` runs at every start of the server while the plugin is active. The others run once, when it happens */
export interface Plugin {
  setup: (pp: PluginContext) => void | Promise<void>;
  install?: (pp: PluginContext) => void | Promise<void>;
  activate?: (pp: PluginContext) => void | Promise<void>;
  deactivate?: (pp: PluginContext) => void | Promise<void>;
  update?: (pp: PluginContext, fromVersion: string) => void | Promise<void>;
  /** Runs when the plugin is removed. `setup` has not run then */
  uninstall?: (pp: PluginContext, options: { deleteData: boolean }) => void | Promise<void>;
}

export function definePlugin(plugin: Plugin): Plugin {
  return plugin;
}
