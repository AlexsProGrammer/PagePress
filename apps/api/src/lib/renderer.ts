// PagePress v0.0.46 - 2026-12-31
// The public site's page shell, and the server's side of the blocks in @pagepress/blocks:
// icons, the media library, sanitizing and dynamic data

import {
  DEFAULT_THEME,
  GOOGLE_ANALYTICS_ID,
  contentCss,
  isRightToLeft,
  systemText,
  type SiteLanguage,
  mainFontFile,
  themeToCss,
  type StyleClass,
  type Theme,
} from '@pagepress/types';
import { escapeHtml } from '@pagepress/blocks';
import { formToken } from './form-token.js';
import {
  renderElementsSync,
  renderElementsTree,
  renderTree,
  renderTreeSync,
  type FormState,
  type TreeContext,
  type TreeResult,
} from '@pagepress/blocks/server';
import sanitizeHtml from 'sanitize-html';
import { SANITIZE_OPTIONS, sanitizeRichText, safeCss, safeScript, safeUrl } from './content-safety.js';
import { resolveField, visibilityContextOf } from './dynamic-data.js';
import { iconElement } from './icons.js';
import { mediaByUrl } from './media-library.js';
import { hooks } from './hooks.js';
import { env } from './env.js';
import { recordPluginError } from './plugins/runtime.js';
import type { RenderContext } from './render-context.js';

/** Escaping of an attribute value in the page shell */
function escapeAttr(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

export interface RenderOptions {
  /** Published content of the global elements the content refers to */
  globals?: Map<string, Record<string, unknown>>;
  /** For the builder's canvas: no code, and rules that imitate narrow screens */
  canvas?: boolean;
  /** The page, site and visitor that dynamic data and visibility conditions refer to */
  context?: RenderContext;
  /** The style classes. An element applies them by ID; their CSS is written for the ones it uses */
  classes?: readonly StyleClass[];
  /** Leave out custom code, for HTML that is put into the admin */
  noCode?: boolean;
  /** `p.<id>`, `e.<id>` or `g.<id>`: what the content is from. A form needs it to be sent */
  documentKey?: string;
  turnstileSiteKey?: string;
  /** The language of the request */
  lang?: SiteLanguage;
  /** A form shown again after it was sent without JavaScript */
  formState?: FormState;
  /** Loops and the blocks with data from the server */
  sources?: Pick<TreeContext, 'loop' | 'source' | 'item'>;
}

/** Code Blocks hold code on purpose; everything else is rich text */
function sanitize(html: string, kind: 'rich' | 'code'): string {
  // Safe mode runs no custom code
  if (kind === 'rich' || env.PAGEPRESS_SAFE_MODE) return sanitizeRichText(html);
  return sanitizeHtml(html, { ...SANITIZE_OPTIONS, allowedTags: false, allowedAttributes: false, allowVulnerableTags: true });
}

/** The texts of PagePress in a language. A site with one language keeps them as they are */
export function textOf(lang: SiteLanguage | undefined): ((english: string) => string) | undefined {
  if (!lang?.multilingual) return undefined;
  return (english) => {
    const text = systemText(lang.tag, english);
    return hooks.filters.has('text.translate')
      ? hooks.filters.applySync('text.translate', text, { language: lang.tag, english })
      : text;
  };
}

function treeContext(area: string, theme: Theme, options: RenderOptions): TreeContext {
  const { context } = options;
  return {
    area,
    theme,
    globals: options.globals,
    canvas: options.canvas,
    classes: options.classes,
    resolve: context ? (field) => resolveField(field, context) : undefined,
    visibility: visibilityContextOf(context),
    item: context?.item,
    page: context && {
      viewer: context.viewer && { username: context.viewer.username, role: context.viewer.role },
      member: context.member ? { id: context.member.id, name: context.member.name, email: context.member.email, csrf: context.member.csrf } : null,
      query: context.query ?? {},
      archive: context.archive,
      lang: context.lang?.multilingual ? context.lang.tag : undefined,
    },
    env: { icon: iconElement, media: mediaByUrl, sanitize: options.noCode ? sanitizeRichText : sanitize, consent: context?.site, text: textOf(context?.lang) },
    filters: blockFilters(context),
    documentKey: options.documentKey,
    forms: {
      action: (key) => `/pp-forms/${key}`,
      token: (key) => formToken(key),
      turnstileSiteKey: options.turnstileSiteKey,
      csrf: context?.member?.csrf,
      state: options.formState,
    },
    ...options.sources,
    warn: (message) => {
      console.warn(message);
      // A failing block of a plugin counts against it
      const plugin = /block "([a-z][a-z0-9-]*)\//.exec(message)?.[1];
      if (plugin) void recordPluginError(plugin, message);
    },
  };
}

/** The block hooks run for every element, so they are only passed on when somebody uses them */
function blockFilters(render: RenderContext | undefined): TreeContext['filters'] {
  const props = hooks.filters.has('block.props');
  const html = hooks.filters.has('block.html');
  if (!props && !html) return undefined;
  return {
    props: props
      ? (value, element) => hooks.filters.applySync('block.props', value, { ...element, render: render ?? null })
      : undefined,
    html: html
      ? (value, element) => hooks.filters.applySync('block.html', value, { ...element, render: render ?? null })
      : undefined,
  };
}

/** Render a page's content, header or footer, running the `load` of its blocks */
export function renderContent(
  contentJson: Record<string, unknown> | null,
  area = '',
  theme: Theme = DEFAULT_THEME,
  options: RenderOptions = {},
): Promise<TreeResult> {
  return renderTree(contentJson, treeContext(area, theme, options));
}

/** The same without `load`, which no block needs that this is used for */
export function renderContentJSON(
  contentJson: Record<string, unknown> | null,
  area = '',
  theme: Theme = DEFAULT_THEME,
  options: RenderOptions = {},
): TreeResult {
  return renderTreeSync(contentJson, treeContext(area, theme, options));
}

/**
 * Only the elements of a global element or section template document, without its ROOT.
 * `referenceId` goes in front of their HTML IDs
 */
export function renderElementContent(
  contentJson: Record<string, unknown>,
  referenceId: string,
  theme: Theme,
  options: RenderOptions = {},
): Promise<TreeResult> {
  return renderElementsTree(contentJson, referenceId, treeContext('', theme, options));
}

export { renderElementsSync, treeContext };

/** The Google tag. The ID is checked here too, because a stored value may predate the validation */
function analyticsTags(id: string | undefined): string {
  if (!id || !GOOGLE_ANALYTICS_ID.test(id)) return '';
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
  <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');</script>`;
}

function blockScripts(scripts: string[]): string {
  return scripts.map((script) => `<script>${safeScript(script)}</script>`).join('\n  ');
}

/** The reset, then the theme, then the blocks: later rules win */
function themeStyles(theme: Theme): string {
  return `${BASE_CSS}\n${themeToCss(theme)}`;
}

/** Ask for the text font before the stylesheet needs it */
function fontPreload(theme: Theme): string {
  const file = mainFontFile(theme);
  return file ? `<link rel="preload" href="/fonts/${file}" as="font" type="font/woff2" crossorigin />` : '';
}

export interface AddedHtml {
  head: string;
  bodyStart: string;
  bodyEnd: string;
}

/**
 * Build a full HTML document for a page
 */
export function buildFullPage(options: {
  title: string;
  bodyHtml: string;
  css: string;
  language?: string;
  analyticsId?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  /** `article` for posts, `website` otherwise */
  ogType?: 'website' | 'article';
  /** Script tags with JSON-LD, already escaped */
  jsonLd?: string;
  faviconUrl?: string;
  noIndex?: boolean;
  noFollow?: boolean;
  customBodyClass?: string;
  pageCustomCSS?: string;
  pageCustomJsHead?: string;
  pageCustomJsBody?: string;
  headerHtml?: string;
  headerCss?: string;
  footerHtml?: string;
  footerCss?: string;
  theme?: Theme;
  /** The scripts of the blocks on the page */
  scripts?: string[];
  /** HTML of hooks, written as it is */
  added?: AddedHtml;
}): string {
  const {
    theme = DEFAULT_THEME,
    scripts = [],
    added,
    title,
    bodyHtml,
    css,
    language,
    analyticsId,
    metaDescription,
    canonicalUrl,
    ogTitle,
    ogDescription,
    ogImage,
    ogType = 'website',
    jsonLd,
    faviconUrl,
    noIndex,
    noFollow,
    customBodyClass,
    pageCustomCSS,
    pageCustomJsHead,
    pageCustomJsBody,
    headerHtml,
    headerCss,
    footerHtml,
    footerCss,
  } = options;

  const pageTitle = escapeHtml(title);
  const canonical = safeUrl(canonicalUrl);
  const favicon = safeUrl(faviconUrl);
  const image = safeUrl(ogImage);

  // Collect all CSS
  const allCSS = [
    themeStyles(theme),
    css,
    headerCss || '',
    footerCss || '',
    pageCustomCSS || '',
  ].filter(Boolean).join('\n\n');

  // Meta tags
  const metaTags: string[] = [];
  metaTags.push(`<meta charset="UTF-8" />`);
  metaTags.push(`<meta name="viewport" content="width=device-width, initial-scale=1.0" />`);
  metaTags.push(`<title>${pageTitle}</title>`);

  if (metaDescription) {
    metaTags.push(`<meta name="description" content="${escapeAttr(metaDescription)}" />`);
  }
  if (canonical) {
    metaTags.push(`<link rel="canonical" href="${escapeAttr(canonical)}" />`);
  }
  if (favicon) {
    metaTags.push(`<link rel="icon" href="${escapeAttr(favicon)}" />`);
  }

  // Open Graph tags
  if (ogTitle || title) {
    metaTags.push(`<meta property="og:title" content="${escapeAttr(ogTitle || title)}" />`);
  }
  if (ogDescription || metaDescription) {
    metaTags.push(`<meta property="og:description" content="${escapeAttr(ogDescription || metaDescription || '')}" />`);
  }
  if (image) {
    metaTags.push(`<meta property="og:image" content="${escapeAttr(image)}" />`);
  }
  if (canonical) {
    metaTags.push(`<meta property="og:url" content="${escapeAttr(canonical)}" />`);
  }
  metaTags.push(`<meta property="og:type" content="${ogType}" />`);

  // Robots directives
  const robotsDirectives: string[] = [];
  if (noIndex) robotsDirectives.push('noindex');
  if (noFollow) robotsDirectives.push('nofollow');
  if (robotsDirectives.length > 0) {
    metaTags.push(`<meta name="robots" content="${robotsDirectives.join(', ')}" />`);
  }

  // Twitter card. It repeats the Open Graph values, which some networks read only from there
  metaTags.push(`<meta name="twitter:card" content="summary_large_image" />`);
  metaTags.push(`<meta name="twitter:title" content="${escapeAttr(ogTitle || title)}" />`);
  if (ogDescription || metaDescription) {
    metaTags.push(`<meta name="twitter:description" content="${escapeAttr(ogDescription || metaDescription || '')}" />`);
  }
  if (image) {
    metaTags.push(`<meta name="twitter:image" content="${escapeAttr(image)}" />`);
  }

  return `<!DOCTYPE html>
<html lang="${escapeAttr(language || 'en')}"${language && isRightToLeft(language) ? ' dir="rtl"' : ''}>
<head>
  ${metaTags.join('\n  ')}
  ${fontPreload(theme)}
  ${jsonLd || ''}
  <style>${safeCss(allCSS)}</style>
  ${analyticsTags(analyticsId)}
  ${[added?.head, pageCustomJsHead && `<script>${safeScript(pageCustomJsHead)}</script>`].filter(Boolean).join('\n  ')}
</head>
<body${customBodyClass ? ` class="${escapeAttr(customBodyClass)}"` : ''}>${added?.bodyStart ? `\n  ${added.bodyStart}` : ''}
  ${headerHtml || ''}
  <main>${bodyHtml}</main>
  ${footerHtml || ''}
  ${blockScripts(scripts)}
  ${[added?.bodyEnd, pageCustomJsBody && `<script>${safeScript(pageCustomJsBody)}</script>`].filter(Boolean).join('\n  ')}
</body>
</html>`;
}

/**
 * The reset the builder's canvas has (Tailwind preflight). `:where` keeps it below the theme
 */
const BASE_CSS = `
/* PagePress Base Styles */
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid hsl(0 0% 89.8%); }
:where(html) { -webkit-text-size-adjust: 100%; tab-size: 4; }
:where(h1, h2, h3, h4, h5, h6) { font-size: inherit; font-weight: inherit; }
:where(a) { color: inherit; text-decoration: inherit; }
:where(b, strong) { font-weight: bolder; }
:where(ol, ul, menu) { list-style: none; }
:where(img, svg, video, canvas, audio, iframe, embed, object) { display: block; vertical-align: middle; }
:where(img, video) { max-width: 100%; height: auto; }
:where(hr) { height: 0; color: inherit; border-top-width: 1px; }
:where(button, input, select, textarea) { font: inherit; letter-spacing: inherit; color: inherit; background-color: transparent; }
:where(table) { text-indent: 0; border-color: inherit; border-collapse: collapse; }
:where(code, kbd, samp, pre) { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 1em; }
[hidden] { display: none !important; }
${contentCss()}
`;

/**
 * Build a simple 404 page
 */
export function build404Page(options: {
  title?: string;
  language?: string;
  analyticsId?: string;
  faviconUrl?: string;
  customHtml?: string;
  customCss?: string;
  headerHtml?: string;
  headerCss?: string;
  footerHtml?: string;
  footerCss?: string;
  theme?: Theme;
  scripts?: string[];
  added?: AddedHtml;
  text?: (english: string) => string;
}): string {
  const {
    added,
    text = (english: string) => english,
    scripts = [],
    title = 'Page Not Found',
    language,
    analyticsId,
    faviconUrl,
    customHtml,
    customCss,
    headerHtml,
    headerCss,
    footerHtml,
    footerCss,
    theme = DEFAULT_THEME,
  } = options;

  const bodyContent = customHtml || `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:60vh;text-align:center;padding:2rem;">
      <h1 style="font-size:4rem;font-weight:800;">404</h1>
      <p style="font-size:1.25rem;color:var(--pp-color-secondary);margin-top:1rem;">${text("The page you're looking for doesn't exist.")}</p>
      <a href="/" style="margin-top:2rem;padding:0.75rem 1.5rem;background:var(--pp-color-primary);color:#fff;border-radius:0.375rem;text-decoration:none;font-weight:500;">${text('Go Home')}</a>
    </div>`;

  const allCSS = [themeStyles(theme), customCss || '', headerCss || '', footerCss || ''].filter(Boolean).join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeAttr(language || 'en')}"${language && isRightToLeft(language) ? ' dir="rtl"' : ''}>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  ${safeUrl(faviconUrl) ? `<link rel="icon" href="${escapeAttr(safeUrl(faviconUrl))}" />` : ''}
  <meta name="robots" content="noindex, nofollow" />
  ${fontPreload(theme)}
  <style>${safeCss(allCSS)}</style>
  ${analyticsTags(analyticsId)}${added?.head ? `\n  ${added.head}` : ''}
</head>
<body>${added?.bodyStart ? `\n  ${added.bodyStart}` : ''}
  ${headerHtml || ''}
  <main>${bodyContent}</main>
  ${footerHtml || ''}
  ${blockScripts(scripts)}${added?.bodyEnd ? `\n  ${added.bodyEnd}` : ''}
</body>
</html>`;
}
