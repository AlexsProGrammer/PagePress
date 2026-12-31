// PagePress v0.0.36 - 2026-12-30
// Builds the HTML document of a page, for the public site and the draft preview

import { publicStylesheets } from './plugins/admin-assets.js';
import { eq, inArray } from 'drizzle-orm';
import { db } from './db.js';
import { breakpointWidths, languageOf, mainLanguage, systemText, type SiteLanguage, type Crumb, type TemplateTarget, type Theme } from '@pagepress/types';
import { buildTrail } from './breadcrumbs.js';
import { markCurrent, visibleMenu } from './menus.js';
import { pageSettings, terms, taxonomies } from './schema.js';
import { inLanguage, loadTemplates, templateFor, termIdsFor, type LiveTemplate } from './templates.js';
import { formatTag, loopResults, newQueryCache, sourceOf, toItems, typesOf, type QueryCache } from './query-entries.js';
import { entryBody, type EntryView } from './entry-view.js';
import { getFormSettings } from './form-settings.js';
import { listingTree, type ListingKind } from './listing-tree.js';
import type { StoredSettings } from './settings-service.js';
import { getTheme } from './theme-service.js';
import { renderContent, renderElementContent, buildFullPage, build404Page, textOf, type AddedHtml } from './renderer.js';
import { hooks } from './hooks.js';
import { env } from './env.js';
import { loadGlobalElements } from './global-elements.js';
import { loadStyleClasses } from './style-classes.js';
import { loadPageInfo, resolveField, visibilityContextOf, type PageRow } from './dynamic-data.js';
import { audienceOf } from './access.js';
import { accountData, memberData } from './member-data.js';
import type { LoopItem, LoopResult, TreeContext } from '@pagepress/blocks/server';
import type { FilterData, Props } from '@pagepress/blocks';
import type { ArchiveInfo, ContentItem, RenderContext, Viewer } from './render-context.js';
import type { MemberInfo } from '@pagepress/plugin-sdk';
import { jsonLdTags, structuredData, faqData } from './seo.js';
import { describeRender, type ScriptVisitor } from './scripts.js';
import { alternatesOf, hreflangTags, languageLinks, type Alternate } from './language-links.js';

/** A rendered document. `personal` means that it depends on the visitor and must not be cached */
export interface RenderedPage {
  html: string;
  personal: boolean;
  /** Of the loops with pages, the one with the most */
  pagination?: { page: number; totalPages: number };
}

// ─── Settings Helpers ──────────────────────────────────────────────────

/** Fill `%page%` and `%site%` of the title template */
export function formatTitle(settings: StoredSettings, page: string): string {
  const values: Record<string, string> = { page, site: settings.siteTitle };
  return settings.titleTemplate.replace(/%(page|site)%/g, (_match, name: string) => values[name]!);
}

/** Social networks want a full address. An upload gets the one of the site in front */
function absoluteUrl(url: string, siteUrl: string): string {
  return url.startsWith('/') ? `${siteUrl.replace(/\/$/, '')}${url}` : url;
}

// ─── Template Loading ──────────────────────────────────────────────────

type Content = Record<string, unknown> | null;

/** A header or footer, with the template it comes from */
interface Area {
  id: string | null;
  content: Content;
}

const NO_AREA: Area = { id: null, content: null };

function area(templates: LiveTemplate[], kind: 'header' | 'footer' | 'notfound', target: TemplateTarget): Area {
  const template = templateFor(templates, kind, target);
  return template ? { id: template.id, content: template.content } : NO_AREA;
}

/** Where the document is on the site, for menus and breadcrumbs */
interface Location {
  /** Empty for a document without an address, such as the 404 page */
  path: string;
  trail: () => Promise<Crumb[]>;
  /** The same content in other languages, and the address without its language */
  alternates?: Alternate[];
  rest?: string;
}

const NOWHERE: Location = { path: '', trail: async () => [] };

/** The data of a Nav Menu block */
async function menuData(props: Props, context: RenderContext, location: Location, theme: Theme) {
  const { lang } = context;
  const menuId = String(props.menu ?? '');
  const menu = menuId ? await visibleMenu(menuId, visibilityContextOf(context), lang) : null;
  const widths = breakpointWidths(theme);
  const mobile = { never: 0, portrait: widths.mobilePortrait, mobile: widths.mobile, tablet: widths.tablet };
  const data = {
    widths: { tablet: widths.tablet, mobile: widths.mobile },
    mobileWidth: mobile[props.mobileFrom as keyof typeof mobile] ?? widths.mobile,
  };
  if (!menu) return { ...data, items: [], personal: false };
  const items = hooks.filters.has('menu.items')
    ? await hooks.filters.apply('menu.items', menu.items, { ...context, menuId, menuName: menu.name })
    : menu.items;
  // Everything between the homepage and this page
  const above = (await location.trail()).slice(1, -1).flatMap((crumb) => (crumb.url ? [crumb.url] : []));
  return { ...data, items: markCurrent(items, location.path, new Set(above)), personal: menu.personal };
}

/** What loops and the blocks with server data need, shared by all areas of one page */
function dataSources(
  context: RenderContext, cache: QueryCache, path: string, theme: Theme, location: Location,
): Pick<TreeContext, 'loop' | 'source' | 'item'> {
  const href = (page: number) => {
    const params = new URLSearchParams(context.query);
    if (page > 1) params.set('page', String(page));
    else params.delete('page');
    const text = params.toString();
    return text ? `?${text}` : path || '?';
  };
  return {
    item: context.item,
    loop: async (props: Props, parent: unknown): Promise<LoopResult> => {
      const current = (parent as ContentItem | null) ?? context.item;
      const { items, page, totalPages, query } = await loopResults(props, context, current, cache);
      return {
        items: items.map((item): LoopItem => {
          const own = { ...context, item };
          return { key: item.id.slice(0, 8), item, resolve: (field) => resolveField(field, own) };
        }),
        ...(query.pagination !== 'none' && { pagination: { mode: query.pagination, page, totalPages, href } }),
      };
    },
    source: async (name, props, item) => {
      if (name === 'entryContent') return entryText((item as ContentItem | null) ?? context.item, String(props.field ?? ''));
      if (name === 'queryFilter') return filterData(props, context, cache);
      if (name === 'menu') return menuData(props, context, location, theme);
      if (name === 'breadcrumbs') return { items: await location.trail() };
      if (name === 'languages') {
        return context.lang?.multilingual
          ? { items: await languageLinks(context.site, context.lang, location.alternates ?? [], location.rest ?? '/') }
          : { items: [] };
      }
      if (name === 'account') return accountData(props, context, path);
      if (name === 'memberData') return memberData(props, context, (item as ContentItem | null) ?? context.item, path, cache);
      return undefined;
    },
  };
}

/** The rich text of an entry, for the Entry Content block */
function entryText(item: ContentItem | null, key: string): string {
  const source = item && sourceOf(item);
  if (!source) return '';
  const field = key
    ? source.type.fields.find((one) => one.key === key)
    : source.type.fields.find((one) => one.type === 'richtext');
  const value = field && source.data[field.key];
  if (typeof value !== 'string') return '';
  return field!.type === 'richtext' ? value : `<p style="white-space:pre-line">${value.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`;
}

async function filterData(props: Props, context: RenderContext, cache: QueryCache): Promise<FilterData> {
  const type = (await typesOf(cache)).find((one) => one.slug === (context.archive?.type ?? props.type));
  const data: FilterData = { terms: [], term: context.query?.term ?? '', sorts: [], sort: context.query?.sort ?? '' };
  if (!type) return data;
  if (props.showTerms !== false && type.settings.taxonomies.length > 0) {
    const found = await db.select({ id: terms.id, name: terms.name, locale: terms.locale, translationGroup: terms.translationGroup }).from(terms)
      .innerJoin(taxonomies, eq(taxonomies.id, terms.taxonomyId))
      .where(inArray(taxonomies.slug, type.settings.taxonomies)).orderBy(terms.name);
    data.terms = inLanguage(found, context.lang?.locale ?? '').map(({ id, name }) => ({ id, name }));
  }
  const range = type.fields.find((field) => field.key === props.rangeField && field.type === 'number');
  if (range) {
    data.range = {
      field: range.key, label: range.label,
      min: context.query?.[`min_${range.key}`] ?? '', max: context.query?.[`max_${range.key}`] ?? '',
    };
  }
  for (const key of String(props.sortFields ?? '').split(',').map((one) => one.trim()).filter(Boolean)) {
    const text = (english: string, values?: Record<string, string>) => systemText(formatTag(context.lang), english, values);
    const label = key === 'title' ? text('Title') : key === 'publishedAt' ? text('Date') : type.fields.find((field) => field.key === key)?.label;
    if (!label) continue;
    data.sorts.push({ value: `${key}:asc`, label: text('{label} (ascending)', { label }) }, { value: `${key}:desc`, label: text('{label} (descending)', { label }) });
  }
  return data;
}

/**
 * The results of one loop for the builder's canvas: what its design is rendered with, without the
 * first result, which the canvas shows as the editable one
 */
export async function renderLoopPreview(
  content: Record<string, unknown>,
  context: RenderContext,
): Promise<{ html: string; css: string; items: ContentItem[] }> {
  const theme = await getTheme();
  const cache = newQueryCache(audienceOf(context));
  const sources = dataSources(context, cache, '', theme, NOWHERE);
  let items: ContentItem[] = [];
  const loop = sources.loop!;
  sources.loop = async (props, parent) => {
    const result = await loop(props, parent);
    // Loops inside the design show all their results
    if (parent !== context.item) return result;
    items = result.items.map((entry) => entry.item as ContentItem);
    return { items: result.items.slice(1) };
  };
  const globals = await loadGlobalElements([content]);
  const rendered = await renderElementContent(content, 'pp-canvas', theme, {
    globals, context, canvas: true, noCode: true, classes: await loadStyleClasses(), sources,
  });
  return { html: rendered.html, css: rendered.css, items };
}

/** Render header, body and footer, with the global elements of all three loaded at once */
const templateKey = (id: string | null) => (id ? `p.${id}` : undefined);

async function renderAreas(theme: Theme, context: RenderContext | undefined, header: Content, body: Content, footer: Content, path = '', cache = newQueryCache(), location = NOWHERE,
  keys: Partial<Record<'header' | 'body' | 'footer', string>> = {}) {
  const globals = await loadGlobalElements([header, body, footer], context?.lang?.locale);
  const classes = await loadStyleClasses();
  const sources = context ? dataSources(context, cache, path, theme, location) : {};
  // Only asked for when a form could need it, to save a query on every other page
  const turnstileSiteKey = [header, body, footer, ...globals.values()].some((content) => JSON.stringify(content)?.includes('"turnstile":true'))
    ? (await getFormSettings()).turnstileSiteKey : undefined;
  const render = (content: Content, area: string, documentKey?: string) =>
    content ? renderContent(content, area, theme, { globals, context, classes, sources, documentKey, turnstileSiteKey, lang: context?.lang }) : Promise.resolve(null);
  const [headerResult, bodyResult, footerResult] = await Promise.all([
    render(header, 'header', keys.header), render(body, '', keys.body), render(footer, 'footer', keys.footer),
  ]);
  const results = { header: headerResult, body: bodyResult, footer: footerResult };
  const all = [results.header, results.body, results.footer];
  const personal = all.some((result) => result?.personal ?? false);
  const pagination = all.flatMap((result) => result?.pagination ?? []).sort((a, b) => b.totalPages - a.totalPages)[0];
  return { ...results, personal, pagination };
}

/** A document of its own that shows elements, for previews of templates and global elements */
export async function renderElementPage(content: Record<string, unknown>, title: string): Promise<string> {
  const theme = await getTheme();
  const globals = await loadGlobalElements([content]);
  const classes = await loadStyleClasses();
  const { html, css, scripts } = await renderElementContent(content, 'pp-preview', theme, { globals, canvas: true, classes });
  return buildFullPage({ theme, title, bodyHtml: html, css, scripts, noIndex: true, noFollow: true });
}

// ─── Page Settings Loading ─────────────────────────────────────────────

interface PageSEOSettings {
  metaTitle?: string;
  metaDescription?: string;
  noIndex?: boolean;
  noFollow?: boolean;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  customCSS?: string;
  jsHead?: string;
  jsBody?: string;
  disableHeader?: boolean;
  disableFooter?: boolean;
  customBodyClass?: string;
}

async function getPageSettings(pageId: string, own?: Record<string, unknown> | null): Promise<PageSEOSettings> {
  // Entries bring their settings with them
  const settings = own !== undefined ? own ?? {} : ((await db
    .select()
    .from(pageSettings)
    .where(eq(pageSettings.pageId, pageId)))[0]?.settings || {}) as Record<string, unknown>;
  const seo = (settings.seo || {}) as Record<string, unknown>;
  const social = (settings.social || {}) as Record<string, unknown>;
  const customCode = (settings.customCode || {}) as Record<string, unknown>;

  return {
    metaTitle: seo.metaTitle as string | undefined,
    metaDescription: seo.metaDescription as string | undefined,
    noIndex: seo.noIndex as boolean | undefined,
    noFollow: seo.noFollow as boolean | undefined,
    ogTitle: social.ogTitle as string | undefined,
    ogDescription: social.ogDescription as string | undefined,
    ogImage: social.ogImage as string | undefined,
    customCSS: customCode.css as string | undefined,
    jsHead: customCode.jsHead as string | undefined,
    jsBody: customCode.jsBody as string | undefined,
    disableHeader: settings.disableHeader as boolean | undefined,
    disableFooter: settings.disableFooter as boolean | undefined,
    customBodyClass: settings.customBodyClass as string | undefined,
  };
}

/** What the filters add to the document */
async function addedHtml(
  context: RenderContext,
  visitor: ScriptVisitor | undefined,
  areas: Area[],
): Promise<{ added: AddedHtml; personal: boolean }> {
  const described = describeRender(context, visitor, areas.flatMap((area) => (area.id ? [area.id] : [])));
  const added = {
    // The stylesheets of plugins come first, so that a hook can override them
    head: await hooks.filters.apply('page.head', publicStylesheets(), context),
    bodyStart: await hooks.filters.apply('page.bodyStart', '', context),
    bodyEnd: await hooks.filters.apply('page.bodyEnd', '', context),
  };
  return { added, personal: described.personal };
}

// ─── Page Rendering Pipeline ───────────────────────────────────────────

/** What makes an archive, category or search page */
export interface Listing {
  kind: ListingKind;
  info: ArchiveInfo;
  /** The address of the feed, for the lists of posts */
  feed?: string;
}

export async function renderPage(
  page: PageRow & {
    contentJson: Record<string, unknown> | null;
    path?: string | null;
    parentId?: string | null;
    type?: string;
    publishedAt?: Date | null;
    updatedAt?: Date | null;
    locale?: string;
    translationGroup?: string | null;
    /** The settings of an entry, or of a page when the caller has read them already */
    settings?: Record<string, unknown> | null;
  },
  settings: StoredSettings,
  /** A preview is never indexed and not counted by Analytics */
  options: {
    preview?: boolean; withoutLayout?: boolean; viewer?: Viewer | null; visitor?: ScriptVisitor;
    member?: MemberInfo | null;
    /** The parameters of the address */
    query?: Readonly<Record<string, string>>;
    /** The entry the document is, or for the preview of a template the one it is shown with */
    entry?: EntryView;
    listing?: Listing;
    /** The language of the request. Left out for a preview: then it is the one of the document */
    lang?: SiteLanguage;
    /** The kind of template that is previewed */
    templateKind?: string | null;
  } = {},
): Promise<RenderedPage> {
  const theme = await getTheme();

  // 1. Load page-specific settings (SEO, custom code)
  const pageConfig = await getPageSettings(page.id, page.settings);
  const lang = options.lang ?? languageOf(settings, page.locale ?? '');
  const cache = newQueryCache(audienceOf(options), lang);
  const { entry, listing } = options;
  const item = entry ? (await toItems([entry.row], cache))[0]! : null;
  const context: RenderContext = {
    site: settings,
    page: listing ? null : await loadPageInfo(page),
    viewer: options.viewer ?? null,
    member: options.member ?? null,
    item,
    query: options.query ?? {},
    ...(listing && { archive: listing.info }),
    lang,
  };

  // 2. Choose the header, footer and, for an entry without a design or a listing, the template
  const templates = await loadTemplates(lang.locale);
  // Rules name the page of the main language: they hold for its translations too
  const ruleId = page.translationGroup ?? page.id;
  const target: TemplateTarget = listing
    ? { kind: listing.kind, type: listing.info.type, termIds: listing.info.term ? [listing.info.term.id] : [] }
    : entry && !options.templateKind
      ? { kind: 'entry', id: ruleId, type: item!.type, termIds: await termIdsFor(templates, page.id) }
      : { kind: 'page', id: ruleId, type: 'page' };
  const header = pageConfig.disableHeader || options.withoutLayout ? NO_AREA : area(templates, 'header', target);
  const footer = pageConfig.disableFooter || options.withoutLayout ? NO_AREA : area(templates, 'footer', target);

  let content = page.contentJson;
  let fallback: Promise<string> | null = null;
  let used: string | null = null;
  if (listing) {
    const template = templateFor(templates, listing.kind, target)
      ?? (listing.kind === 'category' ? templateFor(templates, 'archive', { ...target, kind: 'archive' }) : null);
    content = template?.content ?? listingTree(listing.kind);
    used = template?.id ?? null;
  } else if (entry && !options.templateKind && !hasElements(page.contentJson)) {
    // The order: the entry's own design, the best template, the simple standard view
    const template = templateFor(templates, 'single', target);
    content = template?.content ?? null;
    used = template?.id ?? null;
    if (!template) fallback = entryBody(entry);
  }

  const address = page.isHomepage ? '/' : (page.path ?? '');
  // The same content in the other languages
  const alternates = lang.multilingual && !listing && page.id
    ? await alternatesOf(entry && !options.templateKind ? 'entry' : 'page', page.id, settings)
    : [];
  // What was asked for, without the language: a translation has its own, content of the main language is shown as it is
  const rest = (page.locale ?? '') === lang.locale && lang.prefix
    ? address.slice(lang.prefix.length) || '/'
    : address || '/';
  // Built once, and only when something asks for it
  let trail: Promise<Crumb[]> | undefined;
  const location: Location = {
    path: address,
    alternates: listing ? [] : alternates,
    rest,
    trail: () => trail ??= buildTrail({
      title: page.title,
      path: address,
      isHomepage: page.isHomepage ?? false,
      parentId: page.parentId ?? null,
      entry: entry && !options.templateKind ? { id: entry.row.id, typeId: entry.row.typeId } : undefined,
      listing,
    }, settings, lang.prefix),
  };

  const { header: headerResult, body, footer: footerResult, personal, pagination } = await renderAreas(
    theme, context, header.content, content, footer.content, page.path ?? '', cache, location,
    {
      header: templateKey(header.id),
      // A template that is used, else the entry's or page's own content
      body: templateKey(used) ?? (listing || !page.id ? undefined : `${entry && !options.templateKind ? 'e' : 'p'}.${page.id}`),
      footer: templateKey(footer.id),
    },
  );
  const bodyHtml = fallback ? await fallback : (body?.html ?? '');
  const bodyCss = body?.css ?? '';
  const scripts = [...new Set([headerResult, body, footerResult].flatMap((result) => result?.scripts ?? []))];

  // 5. Build canonical URL: the address the page is stored under, or / for the homepage
  const baseUrl = settings.siteUrl ? settings.siteUrl.replace(/\/$/, '') : '';
  const paged = pagination && pagination.page > 1 ? `?page=${pagination.page}` : '';
  const canonicalUrl = baseUrl && address ? `${baseUrl}${address}${paged}` : undefined;

  // 6. Build full HTML document
  // A page's own meta title is the whole title, otherwise the site's template applies
  const title = pageConfig.metaTitle || formatTitle(settings, page.title);
  const description = pageConfig.metaDescription || settings.siteDescription;
  const image = pageConfig.ogImage || settings.socialImageUrl;

  // Structured data needs absolute addresses. A preview is never indexed, so it gets none
  const jsonLd = !options.preview && !listing && canonicalUrl
    ? jsonLdTags([...faqData([headerResult, body, footerResult].flatMap((result) => result?.faq ?? [])), ...structuredData({ name: settings.siteTitle, url: baseUrl }, {
        title: page.title,
        description,
        url: canonicalUrl,
        isHomepage: page.isHomepage ?? false,
        type: page.type === 'post' ? 'post' : 'page',
        publishedAt: page.publishedAt ?? null,
        updatedAt: page.updatedAt ?? null,
        authorName: context.page?.authorName || undefined,
        ancestors: (await location.trail()).slice(1, -1).flatMap((crumb) => (crumb.url
          ? [{ title: crumb.label, url: `${baseUrl}${crumb.url}` }]
          : [])),
      })])
    : '';

  const extra = await addedHtml(context, options.visitor, [header, footer, { id: used, content: null }]);
  const hreflang = !options.preview && !pageConfig.noIndex && settings.allowIndexing ? hreflangTags(alternates, settings, baseUrl) : '';
  if (hreflang) extra.added.head = [hreflang, extra.added.head].filter(Boolean).join('\n  ');
  // The feed of the posts, on their lists
  if (listing && listing.info.type === 'post' && listing.feed) {
    extra.added.head = [extra.added.head, `<link rel="alternate" type="application/rss+xml" title="${escapeFeed(settings.siteTitle)}" href="${escapeFeed(listing.feed)}">`].filter(Boolean).join('\n  ');
  }
  const document = buildFullPage({
    added: extra.added,
    theme,
    title,
    bodyHtml,
    css: bodyCss,
    scripts,
    language: lang.tag,
    metaDescription: description,
    canonicalUrl,
    ogTitle: pageConfig.ogTitle || pageConfig.metaTitle || page.title,
    ogDescription: pageConfig.ogDescription || description,
    ogImage: image ? absoluteUrl(image, baseUrl) : undefined,
    ogType: page.type === 'post' ? 'article' : 'website',
    jsonLd,
    faviconUrl: settings.faviconUrl,
    noIndex: options.preview || !settings.allowIndexing || pageConfig.noIndex || listing?.kind === 'search',
    noFollow: pageConfig.noFollow,
    analyticsId: options.preview ? undefined : settings.googleAnalyticsId,
    customBodyClass: pageConfig.customBodyClass,
    // Safe mode leaves out all custom code, so that a broken script cannot block the site
    pageCustomCSS: pageConfig.customCSS,
    pageCustomJsHead: env.PAGEPRESS_SAFE_MODE ? undefined : pageConfig.jsHead,
    pageCustomJsBody: env.PAGEPRESS_SAFE_MODE ? undefined : pageConfig.jsBody,
    headerHtml: headerResult?.html,
    headerCss: headerResult?.css,
    footerHtml: footerResult?.html,
    footerCss: footerResult?.css,
  });
  return { html: await hooks.filters.apply('page.html', document, context), personal: personal || extra.personal || !!context.member, pagination };
}

const escapeFeed = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const hasElements = (content: Record<string, unknown> | null) =>
  !!(content?.ROOT as { nodes?: unknown[] } | undefined)?.nodes?.length;

/**
 * Render a 404 page with optional custom template
 */
export async function render404(
  settings: StoredSettings, viewer: Viewer | null = null, visitor?: ScriptVisitor, member: MemberInfo | null = null,
  lang: SiteLanguage = mainLanguage(settings),
): Promise<RenderedPage> {
  const theme = await getTheme();
  const context: RenderContext = { site: settings, page: null, viewer, member, item: null, lang };
  const templates = await loadTemplates(lang.locale);
  const target: TemplateTarget = { kind: 'notfound' };
  const [header, notfound, footer] = [
    area(templates, 'header', target), area(templates, 'notfound', target), area(templates, 'footer', target),
  ];
  const { header: headerResult, body: notfoundTemplate, footer: footerResult, personal } = await renderAreas(
    theme, context, header.content, notfound.content, footer.content, '', newQueryCache(audienceOf(context), lang), NOWHERE,
    { header: templateKey(header.id), body: templateKey(notfound.id), footer: templateKey(footer.id) },
  );
  const extra = await addedHtml(context, visitor, [header, notfound, footer]);

  const document = build404Page({
    added: extra.added,
    theme,
    scripts: [...new Set([headerResult, notfoundTemplate, footerResult].flatMap((result) => result?.scripts ?? []))],
    title: formatTitle(settings, textOf(lang)?.('Page not found') ?? 'Page not found'),
    language: lang.tag,
    text: textOf(lang),
    faviconUrl: settings.faviconUrl,
    analyticsId: settings.googleAnalyticsId,
    customHtml: notfoundTemplate?.html,
    customCss: notfoundTemplate?.css,
    headerHtml: headerResult?.html,
    headerCss: headerResult?.css,
    footerHtml: footerResult?.html,
    footerCss: footerResult?.css,
  });
  return { html: await hooks.filters.apply('page.html', document, context), personal: personal || extra.personal || !!member };
}
