// What the hooks of PagePress carry. Plugins add their own hooks by extending ActionMap and FilterMap:
//
//   declare module '@pagepress/plugin-sdk' {
//     interface FilterMap {
//       'shop.product.price': { value: number; ctx: { product: Product } };
//     }
//   }

import type { SiteLanguage, LoopQuery, MediaItem, SafeUser, SiteSettings, ResolvedMenuItem } from '@pagepress/types';

// ─── What a render knows ───────────────────────────────────────────────

/** The page that is rendered. Null for the 404 page */
export interface PageInfo {
  id: string;
  title: string;
  slug: string;
  isHomepage: boolean;
  createdAt: Date | null;
  authorName: string;
  /** `page`, `template`, or the slug of a content type such as `post` */
  type?: string;
}

/** The logged-in user. Null for a visitor */
export interface Viewer {
  username: string;
  email: string;
  role: string;
  permissions?: readonly string[];
}

/** A logged-in visitor account. Members are never users of the admin */
export interface MemberInfo {
  id: string;
  name: string;
  /** Confirmed: it was proved by a link sent there */
  email: string;
  profile: Readonly<Record<string, unknown>>;
  groupIds: readonly string[];
  /** The names of the groups */
  groups: readonly string[];
  /** Sent with every change, as `_csrf` or the header `x-pp-csrf` */
  csrf: string;
}

export interface RenderContext {
  member?: MemberInfo | null;
  site: Omit<SiteSettings, 'homepageId'>;
  page: PageInfo | null;
  viewer: Viewer | null;
  /** The current entry of a query loop, a template or an entry page */
  item: ContentItem | null;
  /** What the parameters of the address say. Empty for a preview */
  query?: Readonly<Record<string, string>>;
  /** Set on archive, category and search pages */
  archive?: ArchiveInfo;
  /** The language of the request */
  lang?: SiteLanguage;
}

/** An entry as dynamic data shows it: every field already as text */
export interface ContentItem {
  id: string;
  type: string;
  title: string;
  slug: string;
  url: string;
  date: string;
  authorName: string;
  fields: Record<string, string>;
  /** The entries of the relations, one level deep, by the key of the field */
  related: Record<string, ContentItem>;
}

export interface ArchiveInfo {
  /** `page` on a search over everything */
  type: string;
  title: string;
  term?: { id: string; name: string; slug: string };
  search?: string;
}

// ─── Payloads ──────────────────────────────────────────────────────────

export type PageType = 'page' | 'template';

export interface Page {
  id: string;
  title: string;
  slug: string;
  path: string | null;
  type: PageType;
  published: boolean;
  /** The published content. Unpublished changes are in the draft */
  contentJson: Record<string, unknown> | null;
}

/** Who caused an event */
export interface Origin {
  user: SafeUser;
  ip?: string;
}

export type PageSaveReason = 'create' | 'update' | 'draft' | 'restore' | 'duplicate';

export interface PageEvent extends Origin {
  page: Page;
  /** Part of an action on several pages */
  bulk?: boolean;
}

export interface PageSaveValue {
  title: string;
  contentJson: Record<string, unknown>;
}

export interface Entry {
  id: string;
  /** The slug of its content type, such as `post` */
  type: string;
  title: string;
  slug: string;
  path: string | null;
  published: boolean;
  /** The published field values. Unpublished changes are in the draft */
  data: Record<string, unknown>;
  /** The published builder content, for types that have one */
  contentJson: Record<string, unknown> | null;
}

export interface EntryEvent extends Origin {
  entry: Entry;
  bulk?: boolean;
}

export interface EntryValue {
  title: string;
  data: Record<string, unknown>;
  contentJson: Record<string, unknown>;
}

export interface UploadValue {
  originalName: string;
  mimeType: string;
  size: number;
}

export interface BlockContext {
  nodeId: string;
  /** The name of the block, for example `Heading` */
  type: string;
  /** Null for previews of single elements */
  render: RenderContext | null;
}

/** What the public site does with a request. `continue` shows what is there */
export type RouteDecision =
  | { type: 'continue' }
  | { type: 'redirect'; status: 301 | 302 | 303 | 307 | 308; location: string }
  | { type: 'respond'; status: number; html: string }
  | { type: 'notFound' };

export interface SitemapEntry {
  loc: string;
  /** YYYY-MM-DD */
  lastmod?: string;
}

export interface EmailValue {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Set when the handler sent the email itself, through another service. PagePress then does not send it */
  handled?: boolean;
}

// ─── The hooks ─────────────────────────────────────────────────────────

export interface CoreActionMap {
  /** A visitor account was deleted */
  'member.deleted': { id: string; email: string; everything: boolean };
  'page.saved': { page: Page; user: SafeUser; reason: PageSaveReason };
  'page.published': PageEvent;
  'page.unpublished': PageEvent;
  /** A page was moved to the trash */
  'page.deleted': PageEvent & { replacementId?: string };
  /** An entry was stored, drafts included */
  'entry.saved': { entry: Entry; user: SafeUser; reason: PageSaveReason };
  'entry.published': EntryEvent;
  'entry.unpublished': EntryEvent;
  /** An entry was moved to the trash */
  'entry.deleted': EntryEvent;
  'media.uploaded': Origin & { media: MediaItem };
  /** The details or the file changed. `id` is null when several files changed */
  'media.updated': { id: string | null };
  'media.deleted': Origin & { media: MediaItem; usedIn: number; forced: boolean };
  'user.created': {
    created: SafeUser;
    /** Who created the account. The new user itself for `setup` and `invite` */
    user: SafeUser;
    via: 'setup' | 'invite' | 'admin';
    ip?: string;
  };
  'user.login': Origin;
  'user.deleted': Origin & { deleted: { id: string; username: string }; reassignedTo: string };
  /** `user` is left out when no person made the change */
  'settings.updated': { keys: string[]; reset: boolean; user?: SafeUser; ip?: string };
  'form.submitted': { formId: string; formName: string; submissionId: string; page: string; data: Record<string, string> };
  'theme.updated': { sections: string[]; user?: SafeUser; ip?: string };
}

export interface CoreFilterMap {
  'page.beforeSave': {
    value: PageSaveValue;
    ctx: { pageId: string | null; type: PageType; user: SafeUser; reason: PageSaveReason };
  };
  'entry.beforeSave': {
    value: EntryValue;
    ctx: { entryId: string | null; type: string; user: SafeUser; reason: PageSaveReason };
  };
  'media.beforeUpload': { value: UploadValue; ctx: { user: SafeUser; replaces: string | null } };
  /** The query of a loop before it runs. A handler may change it */
  'content.query': { value: LoopQuery; ctx: RenderContext };
  'page.head': { value: string; ctx: RenderContext };
  'page.bodyStart': { value: string; ctx: RenderContext };
  'page.bodyEnd': { value: string; ctx: RenderContext };
  'page.html': { value: string; ctx: RenderContext };
  /** The entries of a menu before it is shown, without the current page marked */
  'menu.items': { value: ResolvedMenuItem[]; ctx: RenderContext & { menuId: string; menuName: string } };
  /** `sync` hooks run while the HTML is built, so their handlers cannot wait */
  'block.props': { value: Record<string, unknown>; ctx: BlockContext; sync: true };
  'block.html': { value: string; ctx: BlockContext; sync: true };
  'route.request': { value: RouteDecision; ctx: { path: string; query: string; viewer: Viewer | null } };
  'sitemap.entries': { value: SitemapEntry[]; ctx: { site: Omit<SiteSettings, 'homepageId'> } };
  /** A text PagePress writes on the site, in another language than the main one. Add languages here */
  'text.translate': { value: string; ctx: { language: string; english: string }; sync: true };
  /** The texts of a new translation, in order. A translation service changes them */
  'content.translate': { value: string[]; ctx: { from: string; to: string } };
  /** Runs when an email is delivered. `template` is `custom` for the email of a plugin */
  'email.send': { value: EmailValue; ctx: { template: string } };
  /** Everything stored about a member. A plugin adds its own part */
  'member.export': { value: Record<string, unknown>; ctx: { id: string; email: string } };
}

/** Extend this to add actions */
export interface ActionMap extends CoreActionMap {}
/** Extend this to add filters and guards. A guard has a name like `shop.beforeOrder` */
export interface FilterMap extends CoreFilterMap {}

export type ActionName = keyof ActionMap & string;
export type FilterName = keyof FilterMap & string;
export type SyncFilterName = { [N in FilterName]: FilterMap[N] extends { sync: true } ? N : never }[FilterName];
export type AsyncFilterName = Exclude<FilterName, SyncFilterName>;

export type FilterValue<N extends FilterName> = FilterMap[N] extends { value: infer V } ? V : never;
export type FilterContext<N extends FilterName> = FilterMap[N] extends { ctx: infer C } ? C : never;

export type ActionHandler<N extends ActionName> = (payload: ActionMap[N]) => void | Promise<void>;
export type FilterHandler<N extends FilterName> = (
  value: FilterValue<N>,
  ctx: FilterContext<N>,
) => N extends SyncFilterName ? FilterValue<N> : FilterValue<N> | Promise<FilterValue<N>>;
