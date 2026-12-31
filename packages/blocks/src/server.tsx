// Turns a stored Craft.js tree into HTML and CSS with react-dom/server. No hydration: the page
// loads no React. Each block is rendered on its own, so that one that fails cannot take the page down

import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_THEME,
  DEVICES,
  GLOBAL_ELEMENT_TYPE,
  breakpointWidths,
  classesCss,
  elementAttributes,
  elementClasses,
  elementAnimation,
  elementDomId,
  FORM_BLOCK,
  formFields,
  hiddenDevicesWithSetting,
  idReplacer,
  isDynamicDataField,
  mergeElementMetadata,
  referencedElement,
  resolveClassRefs,
  rulesUsePersonalData,
  unknownRuleParts,
  type BreakpointWidths,
  type Device,
  type DynamicBindings,
  type DynamicDataField,
  type FormField,
  type StyleClass,
  type Theme,
  type VisibilityContext,
  type VisibilityRules,
} from '@pagepress/types';
import './index.js';
import { elementCss } from './css.js';
import type { BlockContext, BlockDefinition, BlockPage, FormEnv, Props, RenderEnv } from './define.js';
import { checkProps, upgradeProps } from './props.js';
import { getBlock } from './registry.js';
import { reactAttributes } from './safety.js';

interface CraftNode {
  type: { resolvedName: string };
  props: Props;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  custom?: Record<string, unknown>;
  hidden?: boolean;
}

type CraftJSON = Record<string, CraftNode>;

export interface TreeResult {
  html: string;
  css: string;
  /** The scripts of the blocks on the page, each once */
  scripts: string[];
  /** Depends on the visitor, so it must not be cached */
  personal: boolean;
  /** Questions and answers of accordions that are marked as frequently asked questions */
  faq: Array<{ question: string; answer: string }>;
  /** The loops with pages: the one with the most */
  pagination?: { page: number; totalPages: number };
}

/** One result of a loop: what its design is rendered with */
export interface LoopItem {
  /** Unique within the loop, part of the HTML IDs */
  key: string;
  item: unknown;
  resolve: (field: DynamicDataField) => string;
}

export interface LoopResult {
  items: LoopItem[];
  pagination?: { mode: 'numbers' | 'more'; page: number; totalPages: number; href: (page: number) => string };
}

/** What a visitor sent with a form that is shown again, without JavaScript */
export interface FormState {
  /** `<document>.<node>` of the form */
  key: string;
  values: Record<string, string>;
  errors: Record<string, string>;
  message?: string;
  failure?: string;
}

export interface TreeContext {
  /** The page, entry or global element the tree is from, such as `p.<id>`. Forms need it */
  documentKey?: string;
  forms?: {
    action: (formKey: string) => string;
    token: (formKey: string) => string;
    turnstileSiteKey?: string;
    /** The token of a logged-in member */
    csrf?: string;
    state?: FormState;
  };
  /** Keeps the ROOT elements of header, page and footer apart */
  area?: string;
  theme?: Theme;
  /** Published content of the global elements the content refers to */
  globals?: Map<string, Record<string, unknown>>;
  /** For the builder's canvas: no code, and rules that imitate narrow screens */
  canvas?: boolean;
  /** The style classes. An element applies them by ID */
  classes?: readonly StyleClass[];
  /** The value of a dynamic data field */
  resolve?: (field: DynamicDataField) => string;
  /** The current entry of a template or entry page. Loops inside set their own */
  item?: unknown;
  /** What `load` of a block knows about the request */
  page?: BlockPage;
  /** The results of a query loop. Without it loops show nothing */
  loop?: (props: Props, parent: unknown) => Promise<LoopResult>;
  /** Data for blocks that only the server has */
  source?: (name: string, props: Props, item: unknown) => Promise<unknown>;
  /** What visibility conditions are tested against */
  visibility?: VisibilityContext;
  env: Pick<RenderEnv, 'icon' | 'media' | 'sanitize' | 'consent' | 'text'>;
  warn?: (message: string) => void;
  /** Change the settings or the HTML of an element. Left out when nobody wants to, as they run for every element */
  filters?: {
    props?: (props: Props, element: { nodeId: string; type: string }) => Props;
    html?: (html: string, element: { nodeId: string; type: string }) => string;
  };
  /** How long `load` of a block may take */
  loadTimeoutMs?: number;
}

/** What `load` returned for a node, or that it failed. By `path|classBase+nodeId` */
type Loaded = Map<string, { data: unknown } | { failed: true }>;

const loadedKey = (path: string, classBase: string, nodeId: string) => `${path}|${classBase}${nodeId}`;

/** Loops inside loops, at most */
const MAX_DEPTH = 3;

interface Scope {
  json: CraftJSON;
  visited: Set<string>;
  area: string;
  /** In front of every HTML ID: the ID of the reference to a global element */
  prefix: string;
  /** Points `#id` selectors in custom CSS at the prefixed IDs */
  renameCss?: (css: string) => string;
  /** The global elements being rendered, so that none renders inside itself */
  open: Set<string>;
  cssRules: string[];
  /** The classes each element applies. Their CSS comes before the elements' */
  classUses: StyleClass[][];
  scripts: Set<string>;
  breakpoints: BreakpointWidths;
  context: TreeContext;
  loaded: Loaded;
  warn: (message: string) => void;
  personal: boolean;
  /** Set after the first image, so that the others are loaded lazily */
  imageSeen: boolean;
  resolve: TreeContext['resolve'];
  item: unknown;
  /** The results of the loops this is in */
  path: string;
  documentKey: string;
  /** The form this is in */
  form: { key: string; classBase: string; fields: Map<string, FormField>; autofocused: { done: boolean } } | null;
  /** Inside a loop: what the HTML IDs end with. Styles then use classes, written once */
  suffix: string;
  /** The references to global elements this is in, without the loop's part */
  classBase: string;
  /** The different styles an element had, over all results of its loop */
  variants: Map<string, string[]>;
  pagination: { page: number; totalPages: number } | null;
  faq: TreeResult['faq'];
  /** Inside an accordion of frequently asked questions */
  inFaq: boolean;
}

/** Stands for the rendered children while their parent is rendered */
const CHILDREN = `\uE000pp-children-${Math.random().toString(36).slice(2)}\uE000`;

/** React puts a preload link in front of an image that is loaded at once. The page asks for it itself */
const PRELOAD = /^(?:<link rel="preload"[^>]*\/>)+/;

/**
 * React writes `srcSet=""` and `controls=""`. Images, videos and frames are written as the site
 * always wrote them. Code of a Code Block is left alone
 */
function tidy(html: string): string {
  if (html.includes('<script') || html.includes('<style')) return html;
  return html.replace(/<(?:img|video|iframe)\b[^>]*>/g, (tag) => tag
    .replace(/ (srcSet|fetchPriority|autoPlay|playsInline|allowFullScreen)=/g, (_m, name: string) => ` ${name.toLowerCase()}=`)
    .replace(/ (controls|autoplay|loop|muted|playsinline|allowfullscreen)=""/g, ' $1')
    .replace(' style="object-position:', ' style="object-position: '));
}

function markup(element: React.ReactElement, children: string): string {
  return tidy(renderToStaticMarkup(element).replace(PRELOAD, '')).replace(CHILDREN, () => children);
}

/** Whether a binding shows something of the visitor */
function bindingsUsePersonalData(bindings: DynamicBindings | undefined): boolean {
  return Object.values(bindings ?? {}).some((binding) => typeof binding?.field === 'string' && (binding.field.startsWith('user.') || binding.field.startsWith('member.')));
}

/**
 * The bound props replaced by their values, or by the fallback when the value is empty.
 * The blocks escape text and check URLs when they render, so a value cannot inject markup
 */
function bindProps(props: Props, resolve: TreeContext['resolve']): Props {
  const bindings = props.dynamicBindings as DynamicBindings | undefined;
  if (!bindings || typeof bindings !== 'object') return props;

  const next: Props = { ...props };
  for (const [prop, binding] of Object.entries(bindings)) {
    const field = binding?.field;
    if (typeof field !== 'string' || !isDynamicDataField(field)) continue;

    const shown = (resolve ? resolve(field) : '') || (typeof binding.fallback === 'string' ? binding.fallback : '');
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

/** An element comes in when it is scrolled into view. Without the script, or with reduced motion, it is just there */
const ANIMATION_CSS = `@keyframes pp-fade{from{opacity:0}}
@keyframes pp-slide-up{from{opacity:0;transform:translateY(32px)}}
@keyframes pp-slide-left{from{opacity:0;transform:translateX(32px)}}
@keyframes pp-slide-right{from{opacity:0;transform:translateX(-32px)}}
@keyframes pp-zoom{from{opacity:0;transform:scale(0.9)}}
@media (prefers-reduced-motion: no-preference) {
html.pp-anim [data-pp-animate]:not(.pp-in){opacity:0}
.pp-in[data-pp-animate="fade"]{animation:pp-fade .6s both}
.pp-in[data-pp-animate="slide-up"]{animation:pp-slide-up .6s both}
.pp-in[data-pp-animate="slide-left"]{animation:pp-slide-left .6s both}
.pp-in[data-pp-animate="slide-right"]{animation:pp-slide-right .6s both}
.pp-in[data-pp-animate="zoom"]{animation:pp-zoom .6s both}
}`;

const ANIMATION_SCRIPT = `(function(){
if(window.ppAnim||!window.IntersectionObserver||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;window.ppAnim=1;
var o=new IntersectionObserver(function(entries){entries.forEach(function(e){if(!e.isIntersecting)return;o.unobserve(e.target);
e.target.style.animationDelay=(Number(e.target.getAttribute('data-pp-delay'))||0)+'ms';e.target.classList.add('pp-in')})},{threshold:.1});
document.documentElement.classList.add('pp-anim');
[].forEach.call(document.querySelectorAll('[data-pp-animate]'),function(el){o.observe(el)})})();`;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ' };

/** The words of rendered HTML */
function plainText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_m, name: string) => ENTITIES[name]!)
    .replace(/\s+/g, ' ')
    .trim();
}

/** A block that failed: nothing for guests, a message for those who are logged in */
function failed(attrs: Record<string, unknown>, label: string, scope: Scope): string {
  // The result differs between visitors
  scope.personal = true;
  if (!scope.context.visibility?.loggedIn && !scope.context.canvas) return '';
  return renderToStaticMarkup(<div {...attrs} data-pp-block-error="true">The block &quot;{label}&quot; could not be shown.</div>);
}

function renderNode(nodeId: string, scope: Scope): string {
  const node = scope.json[nodeId];
  if (!node) return '';

  // A damaged tree may repeat a node or contain itself
  if (scope.visited.has(nodeId)) {
    scope.warn(`Renderer: skipped element "${nodeId}", which appears more than once`);
    return '';
  }
  scope.visited.add(nodeId);

  const type = typeOf(node);
  if (!type || node.hidden) return '';

  const isRoot = nodeId === 'ROOT';
  const merged = mergeElementMetadata(node.props || {});

  // Visibility is decided here, so hidden content never reaches the visitor
  const rules = merged.visibilityRules as VisibilityRules | undefined;
  const bindings = merged.dynamicBindings as DynamicBindings | undefined;
  if (rulesUsePersonalData(rules) || bindingsUsePersonalData(bindings)) scope.personal = true;
  if (rules?.enabled) {
    const unknown = unknownRuleParts(rules);
    if (unknown.length) {
      scope.warn(`Renderer: element "${nodeId}" has conditions that cannot be evaluated (${unknown.join(', ')}); it stays hidden`);
    }
  }
  const hiddenOn = (merged.metadata as { hiddenOn?: unknown } | undefined)?.hiddenOn;
  const visibility = scope.context.visibility ?? { loggedIn: false, role: 'visitor', isHomepage: false };
  const hidden = hiddenDevicesWithSetting(rules, visibility, hiddenOn);
  if (hidden.length === DEVICES.length) return '';

  const baseId = scope.prefix + elementDomId(isRoot && scope.area ? `${nodeId}-${scope.area}` : nodeId, merged);
  const id = baseId + scope.suffix;

  if (type === GLOBAL_ELEMENT_TYPE) {
    const elementId = referencedElement(node);
    return elementId ? renderReference(elementId, id, nodeId, scope) : '';
  }

  let props = bindProps(merged, scope.resolve);
  if (scope.context.filters?.props) props = scope.context.filters.props(props, { nodeId, type });
  const metadata = props.metadata as { customCSS?: unknown } | undefined;
  if (scope.renameCss && typeof metadata?.customCSS === 'string') {
    props = { ...props, metadata: { ...metadata, customCSS: scope.renameCss(metadata.customCSS) } };
  }
  // Applied classes are IDs in the content; the HTML and the CSS use their names
  const resolved = resolveClassRefs(props, scope.context.classes ?? []);
  props = resolved.props;
  if (resolved.used.length > 0) scope.classUses.push(resolved.used);

  const classes = elementClasses(props);
  const block = getBlock(type);
  let css = '';
  let broken = false;
  if (block) {
    try {
      props = checkProps(block, upgradeProps(block, props, Number(node.custom?.blockVersion ?? 1)), scope.warn);
      css = elementCss(`#${id}`, type, props, { isRoot, breakpoints: scope.breakpoints, simulate: scope.context.canvas });
    } catch (error) {
      broken = true;
      scope.warn(`Renderer: block "${type}" in element "${nodeId}" failed: ${String(error)}`);
    }
  } else {
    css = elementCss(`#${id}`, type, props, { isRoot, breakpoints: scope.breakpoints, simulate: scope.context.canvas });
  }
  // Devices on which a condition hides the element. The server cannot know the screen size
  const rulesOfElement = [css, ...hideOnDevices(`#${id}`, hidden, scope.breakpoints)].filter(Boolean);
  let loopClassName = '';
  if (scope.suffix) loopClassName = loopClass(scope.classBase + nodeId, id, rulesOfElement, scope);
  else scope.cssRules.push(...rulesOfElement);

  const allClasses = [classes, loopClassName].filter(Boolean).join(' ');
  const attrs: Record<string, unknown> = { id, ...(allClasses && { className: allClasses }), ...reactAttributes(elementAttributes(props)) };
  const animation = scope.context.canvas ? null : elementAnimation(props.animation);
  if (animation) {
    attrs['data-pp-animate'] = animation.type;
    if (animation.delay) attrs['data-pp-delay'] = animation.delay;
    if (!scope.cssRules.includes(ANIMATION_CSS)) scope.cssRules.push(ANIMATION_CSS);
    scope.scripts.add(ANIMATION_SCRIPT);
  }

  const loaded = scope.loaded.get(loadedKey(scope.path, scope.classBase, nodeId));
  let children: string;
  // The fields below a form are named by their place in it
  const inner = type === FORM_BLOCK ? { ...scope, form: formScope(nodeId, scope) }
    : type === 'Accordion' ? { ...scope, inFaq: !!props.faq }
      : scope;
  if (type === 'QueryLoop') {
    attrs['data-pp-loop'] = scope.classBase + nodeId;
    if (!broken && loaded && 'failed' in loaded) return failed(attrs, block?.label ?? type, scope);
    const result = (loaded as { data: LoopResult } | undefined)?.data;
    if (result?.pagination && (!scope.pagination || result.pagination.totalPages > scope.pagination.totalPages)) {
      scope.pagination = { page: result.pagination.page, totalPages: result.pagination.totalPages };
    }
    children = result ? renderLoop(node, nodeId, result, scope) : '';
  } else {
    // Child nodes, then linked nodes (e.g., Column slots)
    children = childIds(node).map((childId) => renderNode(childId, inner)).join('');
    if (inner !== scope) {
      scope.personal ||= inner.personal;
      scope.imageSeen ||= inner.imageSeen;
    }
  }

  // Images are rendered in the order of the document, so the first one to come is the first on the page
  const firstImage = type === 'Image' && !scope.imageSeen;
  if (type === 'Image') scope.imageSeen = true;

  if (!block) {
    // Unknown block: say so in the HTML, and keep the children in a div
    const name = type.replace(/[^a-zA-Z0-9_]/g, '');
    scope.warn(`Renderer: unknown block "${name}" in element "${nodeId}"`);
    const wrapper = children ? markup(<div {...attrs}>{CHILDREN}</div>, children) : '';
    return `<!-- PagePress: unknown block "${name}" -->${wrapper}`;
  }

  if (broken) return failed(attrs, block.label, scope);
  if (type === 'AccordionItem' && scope.inFaq) {
    const question = String(props.title ?? '').trim();
    const answer = plainText(children);
    if (question && answer) scope.faq.push({ question, answer });
  }
  const form = formEnv(type, nodeId, inner);
  const html = renderBlock(block, { props, attrs, children, firstImage, form }, nodeId, scope);
  return scope.context.filters?.html ? scope.context.filters.html(html, { nodeId, type }) : html;
}

function renderBlock(
  block: BlockDefinition,
  element: { props: Props; attrs: Record<string, unknown>; children: string; firstImage: boolean; form?: FormEnv },
  nodeId: string,
  scope: Scope,
): string {
  const loaded = scope.loaded.get(loadedKey(scope.path, scope.classBase, nodeId));
  if (loaded && 'failed' in loaded) return failed(element.attrs, block.label, scope);
  // Data that differs between visitors makes the whole page personal
  if ((loaded?.data as { personal?: unknown } | undefined)?.personal === true) scope.personal = true;

  const env: RenderEnv = { ...scope.context.env, mode: 'server', canvas: scope.context.canvas, firstImage: element.firstImage, form: element.form };
  try {
    const { View } = block;
    const html = markup(
      <View props={element.props} attrs={element.attrs} env={env} data={loaded?.data}>
        {element.children ? CHILDREN : undefined}
      </View>,
      element.children,
    );
    const script = typeof block.script === 'function' ? block.script(element.props) : block.script;
    if (script) scope.scripts.add(script);
    return html;
  } catch (error) {
    scope.warn(`Renderer: block "${block.name}" in element "${nodeId}" failed: ${String(error)}`);
    return failed(element.attrs, block.label, scope);
  }
}

function formScope(nodeId: string, scope: Scope): NonNullable<Scope['form']> {
  const fields = formFields(scope.json, nodeId, scope.context.globals);
  return {
    key: `${scope.documentKey}.${nodeId}`,
    classBase: scope.classBase,
    fields: new Map(fields.map((field) => [field.key, field])),
    autofocused: { done: false },
  };
}

/** What the server tells a form or one of its fields */
function formEnv(type: string, nodeId: string, scope: Scope): FormEnv | undefined {
  const { form, context: { forms, canvas } } = scope;
  if (!form) return undefined;
  const state = forms?.state?.key === form.key ? forms.state : undefined;
  if (type === FORM_BLOCK) {
    // A page without a document, such as the builder's preview of an element, cannot be sent
    if (!forms || canvas || !scope.documentKey) return undefined;
    return {
      action: forms.action(form.key),
      token: forms.token(form.key),
      turnstileSiteKey: forms.turnstileSiteKey,
      csrf: forms.csrf,
      message: state?.message,
      failure: state?.failure,
    };
  }
  const field = form.fields.get(scope.classBase.slice(form.classBase.length) + nodeId);
  if (!field) return undefined;
  const error = state?.errors[field.name];
  const autofocus = !!error && !form.autofocused.done;
  if (autofocus) form.autofocused.done = true;
  return { name: field.name, value: state?.values[field.name], error, autofocus };
}

/** Stands for the element's selector while its CSS in a loop is compared */
const SELECTOR = '.pp-loop-element';

/**
 * The CSS of an element in a loop, written once: all results use one class. An element whose style
 * differs between results, such as an image without a file, gets one more class per different style
 */
function loopClass(key: string, id: string, rules: string[], scope: Scope): string {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const css = rules.join('\n\n').replace(new RegExp(`#${escaped}(?![\\w-])`, 'g'), SELECTOR);
  if (!css) return '';
  const known = scope.variants.get(key) ?? [];
  let index = known.indexOf(css);
  if (index === -1) {
    index = known.push(css) - 1;
    scope.variants.set(key, known);
  }
  const name = `pp-l-${key.replace(/[^a-zA-Z0-9_-]/g, '')}${index ? `-${index + 1}` : ''}`;
  // Twice, so that the element weighs more than a class of the theme
  if (index === known.length - 1 && !scope.cssRules.includes(css.replaceAll(SELECTOR, `.${name}.${name}`))) {
    scope.cssRules.push(css.replaceAll(SELECTOR, `.${name}.${name}`));
  }
  return name;
}

function pager(pagination: NonNullable<LoopResult['pagination']>, text: (english: string) => string = (english) => english): string {
  const { mode, page, totalPages, href } = pagination;
  if (mode === 'more') {
    return page < totalPages
      ? renderToStaticMarkup(<nav className="pp-pagination"><a className="pp-more" href={href(page + 1)}>{text('Load more')}</a></nav>)
      : '';
  }
  if (totalPages < 2) return '';
  // The first and last page, and the ones around this one
  const shown = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, totalPages])]
    .filter((number) => number >= 1 && number <= totalPages);
  return renderToStaticMarkup(
    <nav className="pp-pagination" aria-label={text('Pages')}>
      {page > 1 && <a href={href(page - 1)} rel="prev">{text('Previous')}</a>}
      {shown.map((number) => (number === page
        ? <span key={number} aria-current="page">{number}</span>
        : <a key={number} href={href(number)}>{number}</a>))}
      {page < totalPages && <a href={href(page + 1)} rel="next">{text('Next')}</a>}
    </nav>,
  );
}

const typeOf = (node: CraftNode | undefined): string =>
  node?.type?.resolvedName ?? (typeof node?.type === 'string' ? (node.type as string) : '');

const childIds = (node: CraftNode): string[] => [...(node.nodes || []), ...Object.values(node.linkedNodes || {})];

/** The design of a loop once per result, or its "No results" area */
function renderLoop(node: CraftNode, nodeId: string, result: LoopResult, scope: Scope): string {
  const children = childIds(node);
  const empty = children.filter((id) => typeOf(scope.json[id]) === 'NoResults');
  const design = children.filter((id) => !empty.includes(id));

  const items = result.items.map((entry) => {
    const inner: Scope = {
      ...scope,
      item: entry.item,
      resolve: entry.resolve,
      path: `${scope.path}/${nodeId}.${entry.key}`,
      suffix: `${scope.suffix}-${entry.key}`,
      visited: new Set(scope.visited),
    };
    const html = design.map((id) => renderNode(id, inner)).join('');
    scope.personal ||= inner.personal;
    scope.imageSeen ||= inner.imageSeen;
    return `<div class="pp-loop-item">${html}</div>`;
  }).join('');

  if (result.items.length === 0) return empty.map((id) => renderNode(id, scope)).join('');
  return items + (result.pagination ? pager(result.pagination, scope.context.env.text) : '');
}

/** The elements of a global element, in the place of the reference to it */
function renderElements(
  json: CraftJSON, referenceId: string, scope: Scope, classBase = scope.classBase, elementId = referenceId,
): string {
  const prefix = `${referenceId}-`;
  const ids = new Map(
    Object.entries(json).map(([nodeId, node]) => {
      const own = elementDomId(nodeId, mergeElementMetadata(node.props || {}));
      return [own, prefix + own];
    }),
  );
  const inner: Scope = {
    ...scope, json, prefix, classBase, area: '', visited: new Set(['ROOT']), renameCss: idReplacer(ids),
    // A form inside a global element belongs to it, wherever it is used
    documentKey: scope.form ? scope.documentKey : `g.${elementId}`,
  };
  const html = (json.ROOT?.nodes ?? []).map((childId) => renderNode(childId, inner)).join('');
  scope.personal ||= inner.personal;
  scope.pagination = inner.pagination;
  return html;
}

function renderReference(elementId: string, referenceId: string, nodeId: string, scope: Scope): string {
  const content = scope.context.globals?.get(elementId);
  if (!content) {
    scope.warn(`Renderer: global element "${elementId}" does not exist`);
    return '<!-- PagePress: missing global element -->';
  }
  if (scope.open.has(elementId)) {
    scope.warn(`Renderer: global element "${elementId}" contains itself`);
    return '';
  }
  scope.open.add(elementId);
  const html = renderElements(content as unknown as CraftJSON, referenceId, scope, `${scope.classBase}${nodeId}-`, elementId);
  scope.open.delete(elementId);
  return html;
}

function newScope(json: CraftJSON, context: TreeContext, loaded: Loaded): Scope {
  return {
    json,
    context,
    loaded,
    area: context.area ?? '',
    prefix: '',
    visited: new Set(),
    open: new Set(),
    cssRules: [],
    classUses: [],
    scripts: new Set(),
    breakpoints: breakpointWidths(context.theme ?? DEFAULT_THEME),
    warn: context.warn ?? ((message) => console.warn(message)),
    personal: false,
    imageSeen: false,
    resolve: context.resolve,
    item: context.item ?? null,
    path: '',
    documentKey: context.documentKey ?? '',
    form: null,
    suffix: '',
    classBase: '',
    variants: new Map(),
    pagination: null,
    faq: [],
    inFaq: false,
  };
}

/** The CSS of the classes used, then the CSS of the elements. The theme is written before both */
function result(html: string, scope: Scope): TreeResult {
  const css = [classesCss(scope.classUses, scope.breakpoints), ...scope.cssRules].filter(Boolean).join('\n\n');
  return { html, css, scripts: [...scope.scripts], faq: scope.faq, personal: scope.personal, ...(scope.pagination && { pagination: scope.pagination }) };
}

/** Render a tree without running any `load` */
export function renderTreeSync(content: Record<string, unknown> | null, context: TreeContext, loaded: Loaded = new Map()): TreeResult {
  const json = (content ?? {}) as unknown as CraftJSON;
  const root = json.ROOT;
  // A page nobody has built on shows nothing, not an empty box
  if (!root || (root.nodes ?? []).length === 0) return { html: '', css: '', scripts: [], faq: [], personal: false };

  const scope = newScope(json, context, loaded);
  return result(renderNode('ROOT', scope), scope);
}

/**
 * Run the `load` of every block that has one, in parallel and with a time limit. A loop is queried
 * first, and what is in it is loaded once per result
 */
async function loadData(content: Record<string, unknown> | null, context: TreeContext): Promise<Loaded> {
  const loaded: Loaded = new Map();
  const warn = context.warn ?? ((message: string) => console.warn(message));
  const timeout = context.loadTimeoutMs ?? 3000;

  interface Place { path: string; classBase: string; item: unknown; resolve: TreeContext['resolve']; depth: number }

  const timed = <T,>(run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error(`timed out after ${timeout} ms`));
      }, timeout);
    });
    return Promise.race([run(controller.signal), limit]).finally(() => clearTimeout(timer));
  };

  const store = (key: string, name: string, run: (signal: AbortSignal) => Promise<unknown>) => timed(run)
    .then((data) => { loaded.set(key, { data }); return data; })
    .catch((error: unknown) => {
      warn(`Renderer: block "${name}" could not load its data: ${String(error)}`);
      loaded.set(key, { failed: true });
      return undefined;
    });

  async function walk(json: CraftJSON, nodeId: string, place: Place, seen: ReadonlySet<string>): Promise<void> {
    const node = json[nodeId];
    const type = typeOf(node);
    if (!node || !type || node.hidden || seen.has(`${place.classBase}${nodeId}`)) return;
    const above = new Set(seen).add(`${place.classBase}${nodeId}`);
    const key = loadedKey(place.path, place.classBase, nodeId);
    const children = (next: Place, ids = childIds(node)) => Promise.all(ids.map((id) => walk(json, id, next, above)));

    if (type === GLOBAL_ELEMENT_TYPE) {
      const elementId = referencedElement(node);
      const global = elementId ? context.globals?.get(elementId) as unknown as CraftJSON | undefined : undefined;
      if (!global || above.has(`global:${elementId}`)) return;
      const inner = { ...place, classBase: `${place.classBase}${nodeId}-` };
      const within = new Set(above).add(`global:${elementId}`);
      await Promise.all((global.ROOT?.nodes ?? []).map((id) => walk(global, id, inner, within)));
      return;
    }

    const props = () => bindProps(mergeElementMetadata(node.props || {}), place.resolve);
    if (type === 'QueryLoop') {
      if (place.depth >= MAX_DEPTH) {
        warn(`Renderer: loop "${nodeId}" is more than ${MAX_DEPTH} levels deep and stays empty`);
        return;
      }
      if (!context.loop) return;
      const result = await store(key, 'Query Loop', () => context.loop!(props(), place.item)) as LoopResult | undefined;
      if (!result) return;
      const empty = childIds(node).filter((id) => typeOf(json[id]) === 'NoResults');
      if (result.items.length === 0) {
        await children(place, empty);
        return;
      }
      await Promise.all(result.items.map((entry) => children({
        ...place, path: `${place.path}/${nodeId}.${entry.key}`, item: entry.item, resolve: entry.resolve, depth: place.depth + 1,
      }, childIds(node).filter((id) => !empty.includes(id)))));
      return;
    }

    const block = getBlock(type);
    const own = block?.load
      ? store(key, block.name, (signal) => block.load!(props(), {
          ...context.page,
          item: place.item as BlockContext['item'],
          resolve: place.resolve ?? (() => ''),
          signal,
          source: context.source ? (name, given) => context.source!(name, given, place.item) : undefined,
        }))
      : undefined;
    await Promise.all([own, children(place)]);
  }

  const json = (content ?? {}) as unknown as CraftJSON;
  await walk(json, 'ROOT', { path: '', classBase: '', item: context.item ?? null, resolve: context.resolve, depth: 0 }, new Set());
  return loaded;
}

/** Render a tree: conditions, dynamic data, `load`, then HTML, CSS and scripts */
export async function renderTree(content: Record<string, unknown> | null, context: TreeContext): Promise<TreeResult> {
  return renderTreeSync(content, context, await loadData(content, context));
}

/**
 * Only the elements of a global element or section template document, without its ROOT.
 * `referenceId` goes in front of their HTML IDs
 */
export async function renderElementsTree(
  content: Record<string, unknown>,
  referenceId: string,
  context: TreeContext,
): Promise<TreeResult> {
  const loaded = await loadData(content, context);
  return renderElementsSync(content, referenceId, context, loaded);
}

export function renderElementsSync(
  content: Record<string, unknown>,
  referenceId: string,
  context: TreeContext,
  loaded: Loaded = new Map(),
): TreeResult {
  const scope = newScope({}, context, loaded);
  return result(renderElements(content as unknown as CraftJSON, referenceId, scope), scope);
}
