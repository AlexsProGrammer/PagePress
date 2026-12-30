// PagePress v0.0.36 - 2026-12-30
// JSON-to-HTML Renderer — converts Craft.js serialized JSON to HTML

import {
  DEFAULT_THEME,
  DEVICES,
  GLOBAL_ELEMENT_TYPE,
  GOOGLE_ANALYTICS_ID,
  breakpointWidths,
  classesCss,
  contentCss,
  hiddenDevicesWithSetting,
  isDynamicDataField,
  rulesUsePersonalData,
  unknownRuleParts,
  elementAttributes,
  elementClasses,
  elementCss,
  elementDomId,
  headingHtml,
  headingLevel,
  iconPixels,
  idReplacer,
  localUploadUrl,
  mainFontFile,
  mediaSrcset,
  mergeElementMetadata,
  referencedElement,
  resolveClassRefs,
  themeToCss,
  videoSource,
  type BreakpointWidths,
  type Device,
  type DynamicBindings,
  type StyleClass,
  type Theme,
  type VisibilityRules,
} from '@pagepress/types';
import * as lucideIcons from 'lucide-static';
import sanitizeHtml from 'sanitize-html';
import {
  SANITIZE_OPTIONS,
  sanitizeRichText,
  isUrlAttr,
  safeCss,
  safeScript,
  safeTag,
  safeUrl,
} from './content-safety.js';
import { resolveField, visibilityContextOf } from './dynamic-data.js';
import { mediaByUrl } from './media-library.js';
import type { RenderContext } from './render-context.js';

// ─── Types ─────────────────────────────────────────────────────────────

type Props = Record<string, unknown>;

interface CraftNode {
  type: { resolvedName: string };
  props: Props;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  isCanvas?: boolean;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  parent?: string;
}

type CraftJSON = Record<string, CraftNode>;

interface RenderResult {
  html: string;
  css: string;
  /** Depends on the visitor (user data or a user condition), so it must not be cached */
  personal: boolean;
}

interface Element {
  props: Props;
  id: string;
  children: string;
  /** Shown inside the builder: no scripts, no styles of its own */
  canvas: boolean;
  /** The first image of the document is loaded at once, the others when they are near the screen */
  firstImage?: boolean;
}

// ─── Escape Helpers ────────────────────────────────────────────────────

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/** A stored text, or the block's default if there is none */
function textProp(value: unknown, fallback: string): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}

/** ` id="…" class="…"` and the custom attributes of an element */
function attributes({ props, id }: Element, blockClass = ''): string {
  const parts = [`id="${escapeAttr(id)}"`];

  const classes = [blockClass, elementClasses(props)].filter(Boolean).join(' ');
  if (classes) parts.push(`class="${escapeAttr(classes)}"`);

  for (const [name, value] of Object.entries(elementAttributes(props))) {
    parts.push(`${name}="${escapeAttr(isUrlAttr(name) ? safeUrl(value) : value)}"`);
  }

  return ` ${parts.join(' ')}`;
}

/** `href` and `target` of a link */
function linkAttributes(href: string, target: unknown): string {
  const to = textProp(target, '_self') || '_self';
  return ` href="${escapeAttr(href)}" target="${escapeAttr(to)}"${to === '_blank' ? ' rel="noopener noreferrer"' : ''}`;
}

/** The Lucide icon as an inline SVG, or nothing for a name that does not exist */
function iconSvg(name: unknown, size: number, strokeWidth: number): string {
  if (typeof name !== 'string' || !Object.hasOwn(lucideIcons, name)) return '';
  const svg = (lucideIcons as unknown as Record<string, string>)[name]!;
  return svg
    .replace(/\s*\n\s*/g, ' ')
    .replace('width="24"', `width="${size}"`)
    .replace('height="24"', `height="${size}"`)
    .replace('stroke-width="2"', `stroke-width="${strokeWidth}"`)
    .replace('<svg ', '<svg aria-hidden="true" ')
    .trim();
}

// ─── Component Renderers ───────────────────────────────────────────────
// The markup matches the builder components in preview mode; the CSS is in @pagepress/types

function renderBox(element: Element): string {
  const tag = safeTag(element.props.htmlTag);
  return `<${tag}${attributes(element)}>${element.children}</${tag}>`;
}

function renderSection(element: Element): string {
  return `<section${attributes(element)}><div class="pp-section-inner">${element.children}</div></section>`;
}

function renderPlainDiv(element: Element): string {
  return `<div${attributes(element)}>${element.children}</div>`;
}

function renderText(element: Element): string {
  const { htmlContent, text } = element.props;
  const content = typeof htmlContent === 'string' && htmlContent
    ? sanitizeRichText(htmlContent)
    : `<p>${escapeHtml(textProp(text, 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.'))}</p>`;

  return `<div${attributes(element)}><div class="pp-rich">${content}</div></div>`;
}

function renderHeading(element: Element): string {
  const { props } = element;
  const tag = `h${headingLevel(props.level)}`;
  const content = typeof props.htmlContent === 'string' && props.htmlContent
    ? headingHtml(sanitizeRichText(props.htmlContent))
    : escapeHtml(textProp(props.text, 'Heading'));

  const inner = props.linkUrl
    ? `<a${linkAttributes(safeUrl(props.linkUrl) || '#', props.linkTarget)}>${content}</a>`
    : content;

  return `<${tag}${attributes(element)}>${inner}</${tag}>`;
}

/** How wide the image is shown, for the browser to choose a version of it */
function imageSizes(width: unknown): string {
  if (typeof width === 'number') return `${width}px`;
  return width === 'full' ? '100vw' : '(max-width: 1920px) 100vw, 1920px';
}

function renderImage(element: Element): string {
  const src = localUploadUrl(safeUrl(element.props.src));
  // The library knows the size and the alternative text of an upload
  const item = src ? mediaByUrl(src) : undefined;
  // An empty alternative text is taken from the library, if it has one
  const alt = textProp(element.props.alt, 'Image') || item?.altText || '';

  // As in the builder's preview: the alternative text, or nothing
  if (!src) return alt ? `<div${attributes(element)}>${escapeHtml(alt)}</div>` : '';

  const srcset = item ? mediaSrcset(item) : '';
  const size = item?.width ? ` width="${item.width}" height="${item.height}"` : '';
  const responsive = srcset ? ` srcset="${escapeAttr(srcset)}" sizes="${escapeAttr(imageSizes(element.props.width))}"` : '';
  const focus = item?.focalPoint && !/\sstyle=/.test(attributes(element))
    ? ` style="object-position: ${item.focalPoint.x}% ${item.focalPoint.y}%"`
    : '';
  // Only the first image is loaded at once. Its priority tells the browser that it matters most
  const loading = element.firstImage ? ' fetchpriority="high"' : ' loading="lazy"';

  return `<div class="pp-wrap"><img${attributes(element)}${size}${responsive}${focus} src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"${loading} decoding="async" /></div>`;
}

function renderButton(element: Element): string {
  const { props } = element;
  const size = iconPixels(props.iconSize, 16);
  const content = iconSvg(props.iconBefore, size, 2)
    + escapeHtml(textProp(props.text, 'Click me'))
    + iconSvg(props.iconAfter, size, 2);
  const wrapper = props.fullWidth ? 'pp-wrap pp-wrap-full' : 'pp-wrap';

  const button = props.href
    ? `<a${attributes(element)}${linkAttributes(safeUrl(props.href) || '#', props.target)}>${content}</a>`
    : `<button${attributes(element)} type="button">${content}</button>`;

  return `<span class="${wrapper}">${button}</span>`;
}

function renderLink(element: Element): string {
  const { props } = element;
  const href = safeUrl(textProp(props.href, '#')) || '#';
  const text = escapeHtml(textProp(props.text, 'Click here'));
  return `<span class="pp-wrap"><a${attributes(element)}${linkAttributes(href, props.target)}>${text}</a></span>`;
}

function renderDivider(element: Element): string {
  return `<div${attributes(element)}><hr /></div>`;
}

function renderSpacer(element: Element): string {
  return `<div${attributes(element)} aria-hidden="true"></div>`;
}

function renderIcon(element: Element): string {
  const { props } = element;
  const name = textProp(props.iconName, 'Star');
  const svg = iconSvg(name, iconPixels(props.size, 24), Number(props.strokeWidth ?? 2) || 0);
  return `<span${attributes(element)}>${svg}</span>`;
}

function renderIconBox(element: Element): string {
  const { props, children } = element;
  const svg = iconSvg(textProp(props.iconName, 'Star'), iconPixels(props.iconSize, 48), 1.5);
  const tag = /^h[2-6]$/.test(String(props.headingTag)) ? String(props.headingTag) : 'h3';
  const heading = escapeHtml(textProp(props.heading, 'Feature Title'));
  const text = escapeHtml(textProp(props.text, 'Add a short description about this feature.'));

  return `<div${attributes(element)}><div class="pp-iconbox-icon">${svg}</div>`
    + `<div class="pp-iconbox-content"><${tag} class="pp-iconbox-heading">${heading}</${tag}>`
    + `<p class="pp-iconbox-text">${text}</p></div>${children}</div>`;
}

function renderVideo(element: Element): string {
  const { props } = element;
  const video = videoSource(props);
  let inner: string;

  if (video.kind === 'invalid') {
    inner = `<div class="pp-video-error">${escapeHtml(video.message)}</div>`;
  } else if (video.kind === 'embed') {
    inner = `<iframe src="${escapeAttr(video.src)}" title="${video.title}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen loading="lazy"></iframe>`;
  } else {
    const src = localUploadUrl(safeUrl(video.src));
    const poster = safeUrl(props.posterImage);
    const flags = [
      props.controls !== false && 'controls',
      props.autoplay && 'autoplay',
      props.loop && 'loop',
      props.muted && 'muted',
      'playsinline',
      src && `src="${escapeAttr(src)}"`,
      poster && `poster="${escapeAttr(poster)}"`,
    ].filter(Boolean).join(' ');
    inner = `<video ${flags}>Your browser does not support the video tag.</video>`;
  }

  return `<div${attributes(element)}><div class="pp-video-frame">${inner}</div></div>`;
}

function renderHTMLBlock(element: Element): string {
  const { html, css, javascript } = element.props as { html?: string; css?: string; javascript?: string };
  if (!html?.trim() && !css?.trim() && !javascript?.trim()) return '';

  // Inside the admin, code of a Code Block must not run or restyle anything
  if (element.canvas) {
    return `<div${attributes(element)}><div>${sanitizeHtml(html ?? '', SANITIZE_OPTIONS)}</div></div>`;
  }

  // Code Blocks hold code on purpose. Who may write it is checked when saving (code-guard.ts).
  let content = '';
  if (css) content += `<style>${safeCss(css)}</style>`;
  if (html) {
    content += sanitizeHtml(html, {
      ...SANITIZE_OPTIONS,
      allowedTags: false,
      allowedAttributes: false,
      allowVulnerableTags: true,
    });
  }
  const script = javascript ? `<script>${safeScript(javascript)}</script>` : '';

  return `<div${attributes(element)}><div>${content}</div>${script}</div>`;
}

function renderList(element: Element): string {
  const { props } = element;
  const tag = props.listType === 'ol' ? 'ol' : 'ul';
  let content: string;

  if (typeof props.htmlContent === 'string' && props.htmlContent) {
    content = sanitizeRichText(props.htmlContent);
  } else {
    const items = Array.isArray(props.items) ? props.items : ['First item', 'Second item', 'Third item'];
    content = `<${tag}>${items.map((item) => `<li>${escapeHtml(String(item))}</li>`).join('')}</${tag}>`;
  }

  return `<div${attributes(element)}><div>${content}</div></div>`;
}

const RENDERERS: Record<string, (element: Element) => string> = {
  Container: renderBox,
  Div: renderBox,
  Section: renderSection,
  Row: renderPlainDiv,
  Column: renderPlainDiv,
  Text: renderText,
  Heading: renderHeading,
  Image: renderImage,
  Button: renderButton,
  Link: renderLink,
  Divider: renderDivider,
  Spacer: renderSpacer,
  Icon: renderIcon,
  IconBox: renderIconBox,
  Video: renderVideo,
  HTMLBlock: renderHTMLBlock,
  List: renderList,
};

// ─── Main Renderer ─────────────────────────────────────────────────────

export interface RenderOptions {
  /** Published content of the global elements the content refers to */
  globals?: Map<string, Record<string, unknown>>;
  /** For the builder's canvas: no code, and rules that imitate narrow screens */
  canvas?: boolean;
  /** The page, site and visitor that dynamic data and visibility conditions refer to */
  context?: RenderContext;
  /** The style classes. An element applies them by ID; their CSS is written for the ones it uses */
  classes?: readonly StyleClass[];
}

/** What stays the same for all nodes of one document */
interface Scope {
  json: CraftJSON;
  visited: Set<string>;
  /** Keeps the ROOT elements of header, page and footer apart */
  area: string;
  /** In front of every HTML ID: the ID of the reference to a global element */
  prefix: string;
  /** Points `#id` selectors in custom CSS at the prefixed IDs */
  renameCss?: (css: string) => string;
  /** The global elements being rendered, so that none renders inside itself */
  open: Set<string>;
  cssRules: string[];
  /** The classes each element applies, in the order of the element. Their CSS comes before the elements' */
  classUses: StyleClass[][];
  breakpoints: BreakpointWidths;
  options: RenderOptions;
  personal: boolean;
  /** Set after the first image, so that the others are loaded lazily */
  imageSeen: boolean;
}

/** Whether a binding shows something of the visitor */
function bindingsUsePersonalData(bindings: DynamicBindings | undefined): boolean {
  return Object.values(bindings ?? {}).some((binding) => typeof binding?.field === 'string' && binding.field.startsWith('user.'));
}

/**
 * The bound props replaced by their values, or by the fallback when the value is empty.
 * The blocks escape text and check URLs when they render, so a value cannot inject markup
 */
function bindProps(props: Props, ctx: RenderContext | undefined): Props {
  const bindings = props.dynamicBindings as DynamicBindings | undefined;
  if (!bindings || typeof bindings !== 'object') return props;

  const next: Props = { ...props };
  for (const [prop, binding] of Object.entries(bindings)) {
    const field = binding?.field;
    if (typeof field !== 'string' || !isDynamicDataField(field)) continue;

    const value = ctx ? resolveField(field, ctx) : '';
    const shown = value || (typeof binding.fallback === 'string' ? binding.fallback : '');
    if (!shown) continue;

    next[prop] = shown;
    // Rich text would otherwise win over the bound text
    if (prop === 'text') next.htmlContent = '';
  }
  return next;
}

const DEVICE_MEDIA: Record<Device, (widths: BreakpointWidths) => string> = {
  desktop: (w) => `(min-width: ${w.tablet + 1}px)`,
  tablet: (w) => `(min-width: ${w.mobile + 1}px) and (max-width: ${w.tablet}px)`,
  mobile: (w) => `(max-width: ${w.mobile}px)`,
};

/** Hides an element on the given devices only */
function hideOnDevices(selector: string, devices: Device[], widths: BreakpointWidths): string[] {
  return devices.map((device) => `@media ${DEVICE_MEDIA[device](widths)} {\n${selector} {\n  display: none !important;\n}\n}`);
}

/**
 * Render a single node to HTML
 */
function renderNode(nodeId: string, scope: Scope): string {
  const node = scope.json[nodeId];
  if (!node) return '';

  // A damaged tree may repeat a node or contain itself
  if (scope.visited.has(nodeId)) {
    console.warn(`Renderer: skipped element "${nodeId}", which appears more than once`);
    return '';
  }
  scope.visited.add(nodeId);

  const componentType =
    node.type?.resolvedName ?? (typeof node.type === 'string' ? (node.type as string) : '');
  if (!componentType) return '';

  if (node.hidden) return '';

  const isRoot = nodeId === 'ROOT';
  const merged = mergeElementMetadata(node.props || {});

  // Visibility is decided here, so hidden content never reaches the visitor
  const rules = merged.visibilityRules as VisibilityRules | undefined;
  const bindings = merged.dynamicBindings as DynamicBindings | undefined;
  if (rulesUsePersonalData(rules) || bindingsUsePersonalData(bindings)) scope.personal = true;
  if (rules?.enabled) {
    const unknown = unknownRuleParts(rules);
    if (unknown.length) {
      console.warn(`Renderer: element "${nodeId}" has conditions that cannot be evaluated (${unknown.join(', ')}); it stays hidden`);
    }
  }
  const hiddenOn = (merged.metadata as { hiddenOn?: unknown } | undefined)?.hiddenOn;
  const hidden = hiddenDevicesWithSetting(rules, visibilityContextOf(scope.options.context), hiddenOn);
  if (hidden.length === DEVICES.length) return '';

  const id = scope.prefix + elementDomId(isRoot && scope.area ? `${nodeId}-${scope.area}` : nodeId, merged);

  if (componentType === GLOBAL_ELEMENT_TYPE) {
    const elementId = referencedElement(node);
    return elementId ? renderReference(elementId, id, scope) : '';
  }

  let props = bindProps(merged, scope.options.context);
  const metadata = merged.metadata as { customCSS?: unknown } | undefined;
  if (scope.renameCss && typeof metadata?.customCSS === 'string') {
    props = { ...merged, metadata: { ...metadata, customCSS: scope.renameCss(metadata.customCSS) } };
  }
  // Applied classes are IDs in the content; the HTML and the CSS use their names
  const resolved = resolveClassRefs(props, scope.options.classes ?? []);
  props = resolved.props;
  if (resolved.used.length > 0) scope.classUses.push(resolved.used);

  const css = elementCss(`#${id}`, componentType, props, {
    isRoot,
    breakpoints: scope.breakpoints,
    simulate: scope.options.canvas,
  });
  if (css) scope.cssRules.push(css);
  // Devices on which a condition hides the element. The server cannot know the screen size
  scope.cssRules.push(...hideOnDevices(`#${id}`, hidden, scope.breakpoints));

  // Render child nodes, then linked nodes (e.g., Column slots)
  const children = [...(node.nodes || []), ...Object.values(node.linkedNodes || {})]
    .map((childId) => renderNode(childId, scope))
    .join('');

  // Images are rendered in the order of the document, so the first one to come is the first on the page
  const firstImage = componentType === 'Image' && !scope.imageSeen;
  if (componentType === 'Image') scope.imageSeen = true;
  const element = { props, id, children, canvas: scope.options.canvas ?? false, firstImage };
  if (Object.hasOwn(RENDERERS, componentType)) return RENDERERS[componentType]!(element);

  // Unknown component — say so in the HTML, and keep the children in a div
  const name = componentType.replace(/[^a-zA-Z0-9_]/g, '');
  console.warn(`Renderer: unknown block "${name}" in element "${nodeId}"`);
  const wrapper = children ? `<div${attributes(element)}>${children}</div>` : '';
  return `<!-- PagePress: unknown block "${name}" -->${wrapper}`;
}

/** The elements of a global element, in the place of the reference to it */
function renderElements(json: CraftJSON, referenceId: string, scope: Scope): string {
  const prefix = `${referenceId}-`;
  const ids = new Map(
    Object.entries(json).map(([nodeId, node]) => {
      const own = elementDomId(nodeId, mergeElementMetadata(node.props || {}));
      return [own, prefix + own];
    }),
  );
  const inner: Scope = { ...scope, json, prefix, area: '', visited: new Set(['ROOT']), renameCss: idReplacer(ids) };
  return (json.ROOT?.nodes ?? []).map((childId) => renderNode(childId, inner)).join('');
}

function renderReference(elementId: string, referenceId: string, scope: Scope): string {
  const content = scope.options.globals?.get(elementId);
  if (!content) {
    console.warn(`Renderer: global element "${elementId}" does not exist`);
    return '<!-- PagePress: missing global element -->';
  }
  if (scope.open.has(elementId)) {
    console.warn(`Renderer: global element "${elementId}" contains itself`);
    return '';
  }
  scope.open.add(elementId);
  const html = renderElements(content as unknown as CraftJSON, referenceId, scope);
  scope.open.delete(elementId);
  return html;
}

function newScope(json: CraftJSON, area: string, theme: Theme, options: RenderOptions): Scope {
  return {
    json, area, options,
    prefix: '',
    visited: new Set(),
    open: new Set(),
    cssRules: [],
    classUses: [],
    breakpoints: breakpointWidths(theme),
    personal: false,
    imageSeen: false,
  };
}

/** The CSS of the classes used, then the CSS of the elements. The theme is written before both */
function documentCss(scope: Scope): string {
  return [classesCss(scope.classUses, scope.breakpoints), ...scope.cssRules].filter(Boolean).join('\n\n');
}

/**
 * Render Craft.js JSON content to HTML + CSS
 */
export function renderContentJSON(
  contentJson: Record<string, unknown> | null,
  area = '',
  theme: Theme = DEFAULT_THEME,
  options: RenderOptions = {},
): RenderResult {
  const json = (contentJson ?? {}) as unknown as CraftJSON;
  const rootNode = json['ROOT'];
  // A page nobody has built on shows nothing, not an empty box
  if (!rootNode || (rootNode.nodes ?? []).length === 0) return { html: '', css: '', personal: false };

  const scope = newScope(json, area, theme, options);
  const html = renderNode('ROOT', scope);
  return { html, css: documentCss(scope), personal: scope.personal };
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
): RenderResult {
  const scope = newScope({}, '', theme, options);
  const html = renderElements(contentJson as unknown as CraftJSON, referenceId, scope);
  return { html, css: documentCss(scope), personal: scope.personal };
}

/** The Google tag. The ID is checked here too, because a stored value may predate the validation */
function analyticsTags(id: string | undefined): string {
  if (!id || !GOOGLE_ANALYTICS_ID.test(id)) return '';
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
  <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');</script>`;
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
  customHeadCode?: string;
  customFooterCode?: string;
  pageCustomCSS?: string;
  pageCustomJsHead?: string;
  pageCustomJsBody?: string;
  headerHtml?: string;
  headerCss?: string;
  footerHtml?: string;
  footerCss?: string;
  theme?: Theme;
}): string {
  const {
    theme = DEFAULT_THEME,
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
    customHeadCode,
    customFooterCode,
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
<html lang="${escapeAttr(language || 'en')}">
<head>
  ${metaTags.join('\n  ')}
  ${fontPreload(theme)}
  ${jsonLd || ''}
  <style>${safeCss(allCSS)}</style>
  ${analyticsTags(analyticsId)}
  ${customHeadCode ? sanitizeHtml(customHeadCode, { allowedTags: ['script', 'link', 'style', 'meta', 'noscript'], allowedAttributes: false }) : ''}
  ${pageCustomJsHead ? `<script>${safeScript(pageCustomJsHead)}</script>` : ''}
</head>
<body${customBodyClass ? ` class="${escapeAttr(customBodyClass)}"` : ''}>
  ${headerHtml || ''}
  <main>${bodyHtml}</main>
  ${footerHtml || ''}
  ${customFooterCode ? sanitizeHtml(customFooterCode, { allowedTags: ['script', 'noscript', 'div'], allowedAttributes: false }) : ''}
  ${pageCustomJsBody ? `<script>${safeScript(pageCustomJsBody)}</script>` : ''}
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
}): string {
  const {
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
      <p style="font-size:1.25rem;color:var(--pp-color-secondary);margin-top:1rem;">The page you're looking for doesn't exist.</p>
      <a href="/" style="margin-top:2rem;padding:0.75rem 1.5rem;background:var(--pp-color-primary);color:#fff;border-radius:0.375rem;text-decoration:none;font-weight:500;">Go Home</a>
    </div>`;

  const allCSS = [themeStyles(theme), customCss || '', headerCss || '', footerCss || ''].filter(Boolean).join('\n');

  return `<!DOCTYPE html>
<html lang="${escapeAttr(language || 'en')}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  ${safeUrl(faviconUrl) ? `<link rel="icon" href="${escapeAttr(safeUrl(faviconUrl))}" />` : ''}
  <meta name="robots" content="noindex, nofollow" />
  ${fontPreload(theme)}
  <style>${safeCss(allCSS)}</style>
  ${analyticsTags(analyticsId)}
</head>
<body>
  ${headerHtml || ''}
  <main>${bodyContent}</main>
  ${footerHtml || ''}
</body>
</html>`;
}
