// PagePress v0.0.36 - 2026-12-30
// Builds the HTML document of a page, for the public site and the draft preview

import { publicStylesheets } from './plugins/admin-assets.js';
import { eq, and, isNull } from 'drizzle-orm';
import { db } from './db.js';
import type { Theme } from '@pagepress/types';
import { pages, pageSettings } from './schema.js';
import type { StoredSettings } from './settings-service.js';
import { getTheme } from './theme-service.js';
import { renderContent, renderElementContent, buildFullPage, build404Page, type AddedHtml } from './renderer.js';
import { hooks } from './hooks.js';
import { env } from './env.js';
import { loadGlobalElements } from './global-elements.js';
import { loadStyleClasses } from './style-classes.js';
import { loadPageInfo, type PageRow } from './dynamic-data.js';
import type { RenderContext, Viewer } from './render-context.js';
import { ancestorsOf } from './page-paths.js';
import { jsonLdTags, structuredData } from './seo.js';
import { describeRender, type ScriptVisitor } from './scripts.js';

/** A rendered document. `personal` means that it depends on the visitor and must not be cached */
export interface RenderedPage {
  html: string;
  personal: boolean;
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

/**
 * The content of the published system template
 */
async function loadSystemTemplate(templateType: 'header' | 'footer' | 'notfound'): Promise<Area> {
  const [template] = await db
    .select({ id: pages.id, contentJson: pages.contentJson, published: pages.published })
    .from(pages)
    .where(and(eq(pages.type, 'template'), eq(pages.templateType, templateType), isNull(pages.deletedAt)))
    .limit(1);

  return template?.published ? { id: template.id, content: template.contentJson } : NO_AREA;
}

/**
 * The header or footer of a page: its own template, or else the system one
 */
async function loadArea(templateId: string | null, area: 'header' | 'footer'): Promise<Area> {
  if (templateId) {
    const [template] = await db
      .select({ contentJson: pages.contentJson })
      .from(pages)
      .where(and(eq(pages.id, templateId), eq(pages.type, 'template'), isNull(pages.deletedAt)))
      .limit(1);
    if (template?.contentJson) return { id: templateId, content: template.contentJson };
  }
  return loadSystemTemplate(area);
}

/** Render header, body and footer, with the global elements of all three loaded at once */
async function renderAreas(theme: Theme, context: RenderContext | undefined, header: Content, body: Content, footer: Content) {
  const globals = await loadGlobalElements([header, body, footer]);
  const classes = await loadStyleClasses();
  const render = (content: Content, area: string) =>
    content ? renderContent(content, area, theme, { globals, context, classes }) : Promise.resolve(null);
  const [headerResult, bodyResult, footerResult] = await Promise.all([
    render(header, 'header'), render(body, ''), render(footer, 'footer'),
  ]);
  const results = { header: headerResult, body: bodyResult, footer: footerResult };
  const personal = [results.header, results.body, results.footer].some((result) => result?.personal ?? false);
  return { ...results, personal };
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

export async function renderPage(
  page: PageRow & {
    contentJson: Record<string, unknown> | null;
    headerTemplateId: string | null;
    footerTemplateId: string | null;
    path?: string | null;
    parentId?: string | null;
    type?: string;
    publishedAt?: Date | null;
    updatedAt?: Date | null;
    /** The settings of an entry. Pages have theirs in page_settings */
    settings?: Record<string, unknown> | null;
  },
  settings: StoredSettings,
  /** A preview is never indexed and not counted by Analytics */
  options: {
    preview?: boolean; withoutLayout?: boolean; viewer?: Viewer | null; visitor?: ScriptVisitor;
    /** Ready HTML instead of the content, for entries without a builder */
    bodyHtml?: string;
  } = {},
): Promise<RenderedPage> {
  const theme = await getTheme();

  // 1. Load page-specific settings (SEO, custom code)
  const pageConfig = await getPageSettings(page.id, page.settings);
  const context: RenderContext = {
    site: settings,
    page: await loadPageInfo(page),
    viewer: options.viewer ?? null,
    item: null,
  };

  // 2. Load the header and footer, then render them together with the page
  const header = pageConfig.disableHeader || options.withoutLayout ? NO_AREA : await loadArea(page.headerTemplateId, 'header');
  const footer = pageConfig.disableFooter || options.withoutLayout ? NO_AREA : await loadArea(page.footerTemplateId, 'footer');
  const { header: headerResult, body, footer: footerResult, personal } = await renderAreas(
    theme, context, header.content, page.contentJson, footer.content,
  );
  const bodyHtml = options.bodyHtml ?? body?.html ?? '';
  const bodyCss = body?.css ?? '';
  const scripts = [...new Set([headerResult, body, footerResult].flatMap((result) => result?.scripts ?? []))];

  // 5. Build canonical URL: the address the page is stored under, or / for the homepage
  const baseUrl = settings.siteUrl ? settings.siteUrl.replace(/\/$/, '') : '';
  const address = page.isHomepage ? '/' : (page.path ?? '');
  const canonicalUrl = baseUrl && address ? `${baseUrl}${address}` : undefined;

  // 6. Build full HTML document
  // A page's own meta title is the whole title, otherwise the site's template applies
  const title = pageConfig.metaTitle || formatTitle(settings, page.title);
  const description = pageConfig.metaDescription || settings.siteDescription;
  const image = pageConfig.ogImage || settings.socialImageUrl;

  // Structured data needs absolute addresses. A preview is never indexed, so it gets none
  const jsonLd = !options.preview && canonicalUrl
    ? jsonLdTags(structuredData({ name: settings.siteTitle, url: baseUrl }, {
        title: page.title,
        description,
        url: canonicalUrl,
        isHomepage: page.isHomepage ?? false,
        type: page.type === 'post' ? 'post' : 'page',
        publishedAt: page.publishedAt ?? null,
        updatedAt: page.updatedAt ?? null,
        authorName: context.page?.authorName || undefined,
        ancestors: page.isHomepage
          ? []
          : (await ancestorsOf(page.parentId ?? null)).map((ancestor) => ({
              title: ancestor.title,
              url: `${baseUrl}${ancestor.path ?? ''}`,
            })),
      }))
    : '';

  const extra = await addedHtml(context, options.visitor, [header, footer]);
  const document = buildFullPage({
    added: extra.added,
    theme,
    title,
    bodyHtml,
    css: bodyCss,
    scripts,
    language: settings.language,
    metaDescription: description,
    canonicalUrl,
    ogTitle: pageConfig.ogTitle || pageConfig.metaTitle || page.title,
    ogDescription: pageConfig.ogDescription || description,
    ogImage: image ? absoluteUrl(image, baseUrl) : undefined,
    ogType: page.type === 'post' ? 'article' : 'website',
    jsonLd,
    faviconUrl: settings.faviconUrl,
    noIndex: options.preview || !settings.allowIndexing || pageConfig.noIndex,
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
  return { html: await hooks.filters.apply('page.html', document, context), personal: personal || extra.personal };
}

/**
 * Render a 404 page with optional custom template
 */
export async function render404(settings: StoredSettings, viewer: Viewer | null = null, visitor?: ScriptVisitor): Promise<RenderedPage> {
  const theme = await getTheme();
  const context: RenderContext = { site: settings, page: null, viewer, item: null };
  const [header, notfound, footer] = [
    await loadSystemTemplate('header'), await loadSystemTemplate('notfound'), await loadSystemTemplate('footer'),
  ];
  const { header: headerResult, body: notfoundTemplate, footer: footerResult, personal } = await renderAreas(
    theme, context, header.content, notfound.content, footer.content,
  );
  const extra = await addedHtml(context, visitor, [header, notfound, footer]);

  const document = build404Page({
    added: extra.added,
    theme,
    scripts: [...new Set([headerResult, notfoundTemplate, footerResult].flatMap((result) => result?.scripts ?? []))],
    title: formatTitle(settings, 'Page not found'),
    language: settings.language,
    faviconUrl: settings.faviconUrl,
    analyticsId: settings.googleAnalyticsId,
    customHtml: notfoundTemplate?.html,
    customCss: notfoundTemplate?.css,
    headerHtml: headerResult?.html,
    headerCss: headerResult?.css,
    footerHtml: footerResult?.html,
    footerCss: footerResult?.css,
  });
  return { html: await hooks.filters.apply('page.html', document, context), personal: personal || extra.personal };
}
