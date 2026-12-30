// PagePress v0.0.31 - 2026-12-30
// Builds the HTML document of a page, for the public site and the draft preview

import { eq, and } from 'drizzle-orm';
import { db } from './db.js';
import type { Theme } from '@pagepress/types';
import { pages, pageSettings } from './schema.js';
import type { StoredSettings } from './settings-service.js';
import { getTheme } from './theme-service.js';
import { renderContentJSON, buildFullPage, build404Page } from './renderer.js';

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

interface RenderedTemplate {
  html: string;
  css: string;
}

/**
 * Load and render a system template (header, footer, notfound)
 */
async function loadSystemTemplate(templateType: 'header' | 'footer' | 'notfound', theme: Theme): Promise<RenderedTemplate | null> {
  const result = await db
    .select({
      id: pages.id,
      contentJson: pages.contentJson,
      published: pages.published,
    })
    .from(pages)
    .where(and(eq(pages.type, 'template'), eq(pages.templateType, templateType)))
    .limit(1);

  const template = result[0];
  if (!template || !template.published) return null;

  return renderContentJSON(template.contentJson, templateType, theme);
}

/**
 * Load and render a specific template by ID
 */
async function loadTemplateById(templateId: string, area: 'header' | 'footer', theme: Theme): Promise<RenderedTemplate | null> {
  const result = await db
    .select({
      id: pages.id,
      contentJson: pages.contentJson,
    })
    .from(pages)
    .where(and(eq(pages.id, templateId), eq(pages.type, 'template')))
    .limit(1);

  const template = result[0];
  if (!template) return null;

  return renderContentJSON(template.contentJson, area, theme);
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

async function getPageSettings(pageId: string): Promise<PageSEOSettings> {
  const result = await db
    .select()
    .from(pageSettings)
    .where(eq(pageSettings.pageId, pageId));

  const settings = (result[0]?.settings || {}) as Record<string, unknown>;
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

// ─── Page Rendering Pipeline ───────────────────────────────────────────

export async function renderPage(
  page: {
    id: string;
    title: string;
    slug: string;
    contentJson: Record<string, unknown> | null;
    headerTemplateId: string | null;
    footerTemplateId: string | null;
    isHomepage?: boolean;
  },
  settings: StoredSettings,
  /** A preview is never indexed and not counted by Analytics */
  options: { preview?: boolean; withoutLayout?: boolean } = {},
): Promise<string> {
  // 1. Render the page content
  const theme = await getTheme();
  const { html: bodyHtml, css: bodyCss } = renderContentJSON(page.contentJson, '', theme);

  // 2. Load page-specific settings (SEO, custom code)
  const pageConfig = await getPageSettings(page.id);

  // 3. Load header template
  let headerResult: RenderedTemplate | null = null;
  if (!pageConfig.disableHeader && !options.withoutLayout) {
    if (page.headerTemplateId) {
      headerResult = await loadTemplateById(page.headerTemplateId, 'header', theme);
    }
    if (!headerResult) {
      headerResult = await loadSystemTemplate('header', theme);
    }
  }

  // 4. Load footer template
  let footerResult: RenderedTemplate | null = null;
  if (!pageConfig.disableFooter && !options.withoutLayout) {
    if (page.footerTemplateId) {
      footerResult = await loadTemplateById(page.footerTemplateId, 'footer', theme);
    }
    if (!footerResult) {
      footerResult = await loadSystemTemplate('footer', theme);
    }
  }

  // 5. Build canonical URL
  const baseUrl = settings.siteUrl;
  const canonicalUrl = baseUrl ? `${baseUrl.replace(/\/$/, '')}/${page.isHomepage ? '' : page.slug}` : undefined;

  // 6. Build full HTML document
  // A page's own meta title is the whole title, otherwise the site's template applies
  const title = pageConfig.metaTitle || formatTitle(settings, page.title);
  const description = pageConfig.metaDescription || settings.siteDescription;
  const image = pageConfig.ogImage || settings.socialImageUrl;

  return buildFullPage({
    theme,
    title,
    bodyHtml,
    css: bodyCss,
    language: settings.language,
    metaDescription: description,
    canonicalUrl,
    ogTitle: pageConfig.ogTitle || pageConfig.metaTitle || page.title,
    ogDescription: pageConfig.ogDescription || description,
    ogImage: image ? absoluteUrl(image, baseUrl) : undefined,
    faviconUrl: settings.faviconUrl,
    noIndex: options.preview || !settings.allowIndexing || pageConfig.noIndex,
    noFollow: pageConfig.noFollow,
    analyticsId: options.preview ? undefined : settings.googleAnalyticsId,
    customBodyClass: pageConfig.customBodyClass,
    customHeadCode: settings.customHeadCode,
    customFooterCode: settings.customFooterCode,
    pageCustomCSS: pageConfig.customCSS,
    pageCustomJsHead: pageConfig.jsHead,
    pageCustomJsBody: pageConfig.jsBody,
    headerHtml: headerResult?.html,
    headerCss: headerResult?.css,
    footerHtml: footerResult?.html,
    footerCss: footerResult?.css,
  });
}

/**
 * Render a 404 page with optional custom template
 */
export async function render404(settings: StoredSettings): Promise<string> {
  const theme = await getTheme();
  const notfoundTemplate = await loadSystemTemplate('notfound', theme);

  // Load header/footer for 404 too
  const headerResult = await loadSystemTemplate('header', theme);
  const footerResult = await loadSystemTemplate('footer', theme);

  return build404Page({
    theme,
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
}
