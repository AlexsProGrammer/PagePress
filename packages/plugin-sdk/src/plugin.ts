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
  /**
   * The logged-in visitor account, whose email address is confirmed. Null for a change that came
   * without the CSRF token of the session
   */
  member: { id: string; email: string; name: string } | null;
  ip: string;
  /** Whether the user of the request has this permission, such as `content.post.publish` */
  can: (permission: string) => boolean;
  /** A header of the request, by its name in lower case */
  header: (name: string) => string | undefined;
  /** The body exactly as it was sent, of a route with `rawBody`, to check a signature over it */
  rawBody?: string;
  /** A cookie of this plugin, set with `setCookie` */
  cookie: (name: string) => string | undefined;
  /** An HttpOnly cookie of this plugin for the whole site. `maxAge` in seconds, 0 removes it */
  setCookie: (name: string, value: string, maxAge: number) => void;
  /** Return this from the handler to answer with a download instead of JSON */
  file: (content: Uint8Array, name: string, contentType: string) => unknown;
}

export interface PluginAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export type PluginRoute = {
  method: RouteMethod;
  /** Under /pp-admin/api/x/<id>, such as `/reviews/:reviewId` */
  path: string;
  /** Checks the body. Needed for POST, PUT and PATCH */
  body?: Schema;
  /** Leave a public route out of the activity log, when it is called so often that it would fill it */
  quiet?: boolean;
  /** Keep the body as it was sent in `rawBody`, for a signed webhook */
  rawBody?: boolean;
  /** The largest body in bytes, at most 10 MB. The default is 1 MB */
  bodyLimit?: number;
  /**
   * Also offer the route in the public API, at /api/v1/x/<id>, to API keys that have its permission.
   * A route with `public: true` is then open to every key
   */
  api?: boolean;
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

/** An entry of a content type of the plugin */
export interface PluginEntry {
  id: string;
  type: string;
  title: string;
  slug: string;
  /** The public address. Null while it is not published */
  path: string | null;
  published: boolean;
  /** Has changes that are not published */
  hasDraft: boolean;
  trashed: boolean;
  /** The published field values, or with `drafts` the ones being worked on */
  data: Record<string, unknown>;
  /** The categories and tags */
  terms: Array<{ id: string; name: string; slug: string }>;
  /**
   * The ID of the entry in the main language, the entry's own ID while it has no translations. Keep
   * data that every language shares, such as stock and prices, under this ID
   */
  sharedId: string;
}

export interface PluginEntryQuery {
  /** The slug of a content type of the plugin */
  type: string;
  ids?: string[];
  /** Entries with one of these categories or tags, by ID or slug */
  terms?: string[];
  /** Entries that share a category or tag with this one, which is left out */
  sameTermsAs?: string;
  /** Also unpublished entries and unpublished changes, for the admin */
  drafts?: boolean;
  /** The language of the page, as blocks get it in `ctx.lang`. Without it, the main language */
  lang?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface PluginEntryInput {
  title?: string;
  /** Only when the entry is created */
  slug?: string;
  data?: Record<string, unknown>;
  published?: boolean;
  /** Categories by name. Missing ones are created in this taxonomy */
  terms?: { taxonomy: string; names: string[] };
}

export interface PluginTemplate {
  /** Unique within the plugin, such as `single-product` */
  key: string;
  title: string;
  kind: 'single' | 'archive';
  /** The content type it is used for */
  type: string;
  contentJson: Record<string, unknown>;
}

/** A page the plugin needs, such as a cart */
export interface PluginPage {
  /** The address name. Nothing is made when a page has it already */
  slug: string;
  title: string;
  contentJson: Record<string, unknown>;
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
    /** Whether anybody listens, to skip work */
    has: (name: FilterName) => boolean;
    apply: <N extends AsyncFilterName>(name: N, value: FilterValue<N>, ctx: FilterContext<N>) => Promise<FilterValue<N>>;
    applySync: <N extends SyncFilterName>(name: N, value: FilterValue<N>, ctx: FilterContext<N>) => FilterValue<N>;
  };
  /** Describe hooks of your own */
  hooks: { define: (name: ActionName | FilterName, info: HookInfo) => void };
  /** The name of a block starts with the ID of the plugin: `reviews/list` */
  blocks: { register: (block: BlockDefinition) => void };
  routes: { add: (route: PluginRoute) => void };
  /** Content types of the plugin. Its fields cannot be removed by users, who may add their own */
  content: {
    defineType: (type: ContentTypeInput) => void;
    /** Categories of its own. Made at start when missing */
    defineTaxonomy: (slug: string, name: string) => void;
    /** Only types of this plugin. `total` counts all matches */
    find: (query: PluginEntryQuery) => Promise<{ items: PluginEntry[]; total: number }>;
    /** Also finds entries in the trash. Null when there is none */
    get: (id: string) => Promise<PluginEntry | null>;
    create: (user: SafeUser, type: string, input: PluginEntryInput & { title: string }) => Promise<PluginEntry>;
    /** Publishes the change too, unless the entry already has unpublished changes by hand */
    update: (user: SafeUser, id: string, input: PluginEntryInput) => Promise<PluginEntry>;
    /** The values as they would be stored, checked and with cleaned rich text */
    clean: (type: string, data: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
  /** Templates the plugin brings. Users may change them as they like */
  templates: {
    /** Creates it. Does nothing when a template with this key already exists */
    ensure: (template: PluginTemplate) => Promise<void>;
  };
  /** Published pages the plugin needs. Users may change them as they like */
  pages: {
    ensure: (page: PluginPage) => Promise<void>;
  };
  /** The address of the site for links in emails, without a slash at the end. Null when it is not set */
  siteUrl: () => Promise<string | null>;
  /** Encrypt what must be read again, such as a key of a payment service, before storing it */
  secrets: {
    encrypt: (plain: string) => string;
    /** Throws when the key of the server has changed */
    decrypt: (stored: string) => string;
  };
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
    send: (message: { to: string; subject: string; text: string; attachments?: PluginAttachment[] }) => Promise<void>;
  };
  /** The server's copies of the packages a plugin needs */
  libs: {
    react: unknown;
    z: unknown;
    drizzle: unknown;
    sqlite: unknown;
    /** `parse(text)` to rows of cells, and `cell(value)` to a quoted cell that no spreadsheet runs */
    csv: { parse: (text: string) => string[][]; cell: (value: string) => string };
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
