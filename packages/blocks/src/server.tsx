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
  elementDomId,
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
  type StyleClass,
  type Theme,
  type VisibilityContext,
  type VisibilityRules,
} from '@pagepress/types';
import './index.js';
import { elementCss } from './css.js';
import type { BlockDefinition, Props, RenderEnv } from './define.js';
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
}

export interface TreeContext {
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
  /** What visibility conditions are tested against */
  visibility?: VisibilityContext;
  env: Pick<RenderEnv, 'icon' | 'media' | 'sanitize' | 'consent'>;
  warn?: (message: string) => void;
  /** Change the settings or the HTML of an element. Left out when nobody wants to, as they run for every element */
  filters?: {
    props?: (props: Props, element: { nodeId: string; type: string }) => Props;
    html?: (html: string, element: { nodeId: string; type: string }) => string;
  };
  /** How long `load` of a block may take */
  loadTimeoutMs?: number;
}

/** What `load` returned for a node, or that it failed */
type Loaded = Map<CraftNode, { data: unknown } | { failed: true }>;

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
  return Object.values(bindings ?? {}).some((binding) => typeof binding?.field === 'string' && binding.field.startsWith('user.'));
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

  const type = node.type?.resolvedName ?? (typeof node.type === 'string' ? (node.type as string) : '');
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

  const id = scope.prefix + elementDomId(isRoot && scope.area ? `${nodeId}-${scope.area}` : nodeId, merged);

  if (type === GLOBAL_ELEMENT_TYPE) {
    const elementId = referencedElement(node);
    return elementId ? renderReference(elementId, id, scope) : '';
  }

  let props = bindProps(merged, scope.context.resolve);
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
  const attrs = { id, ...(classes && { className: classes }), ...reactAttributes(elementAttributes(props)) };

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
  if (css) scope.cssRules.push(css);
  // Devices on which a condition hides the element. The server cannot know the screen size
  scope.cssRules.push(...hideOnDevices(`#${id}`, hidden, scope.breakpoints));

  // Render child nodes, then linked nodes (e.g., Column slots)
  const children = [...(node.nodes || []), ...Object.values(node.linkedNodes || {})]
    .map((childId) => renderNode(childId, scope))
    .join('');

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
  const html = renderBlock(block, node, { props, attrs, children, firstImage }, nodeId, scope);
  return scope.context.filters?.html ? scope.context.filters.html(html, { nodeId, type }) : html;
}

function renderBlock(
  block: BlockDefinition,
  node: CraftNode,
  element: { props: Props; attrs: Record<string, unknown>; children: string; firstImage: boolean },
  nodeId: string,
  scope: Scope,
): string {
  const loaded = scope.loaded.get(node);
  if (loaded && 'failed' in loaded) return failed(element.attrs, block.label, scope);

  const env: RenderEnv = { ...scope.context.env, mode: 'server', canvas: scope.context.canvas, firstImage: element.firstImage };
  try {
    const { View } = block;
    const html = markup(
      <View props={element.props} attrs={element.attrs} env={env} data={loaded?.data}>
        {element.children ? CHILDREN : undefined}
      </View>,
      element.children,
    );
    if (block.script) scope.scripts.add(block.script);
    return html;
  } catch (error) {
    scope.warn(`Renderer: block "${block.name}" in element "${nodeId}" failed: ${String(error)}`);
    return failed(element.attrs, block.label, scope);
  }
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
  const html = (json.ROOT?.nodes ?? []).map((childId) => renderNode(childId, inner)).join('');
  scope.personal ||= inner.personal;
  return html;
}

function renderReference(elementId: string, referenceId: string, scope: Scope): string {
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
  const html = renderElements(content as unknown as CraftJSON, referenceId, scope);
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
  };
}

/** The CSS of the classes used, then the CSS of the elements. The theme is written before both */
function result(html: string, scope: Scope): TreeResult {
  const css = [classesCss(scope.classUses, scope.breakpoints), ...scope.cssRules].filter(Boolean).join('\n\n');
  return { html, css, scripts: [...scope.scripts], personal: scope.personal };
}

/** Render a tree without running any `load` */
export function renderTreeSync(content: Record<string, unknown> | null, context: TreeContext, loaded: Loaded = new Map()): TreeResult {
  const json = (content ?? {}) as unknown as CraftJSON;
  const root = json.ROOT;
  // A page nobody has built on shows nothing, not an empty box
  if (!root || (root.nodes ?? []).length === 0) return { html: '', css: '', scripts: [], personal: false };

  const scope = newScope(json, context, loaded);
  return result(renderNode('ROOT', scope), scope);
}

/** Run the `load` of every block that has one, in parallel and with a time limit */
async function loadData(content: Record<string, unknown> | null, context: TreeContext): Promise<Loaded> {
  const loaded: Loaded = new Map();
  const jobs: Array<Promise<void>> = [];
  const warn = context.warn ?? ((message: string) => console.warn(message));
  const timeout = context.loadTimeoutMs ?? 3000;

  for (const document of [content, ...(context.globals?.values() ?? [])]) {
    for (const node of Object.values((document ?? {}) as unknown as CraftJSON)) {
      const block = node?.type && getBlock(node.type.resolvedName);
      if (!block?.load || node.hidden) continue;

      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`timed out after ${timeout} ms`));
        }, timeout);
      });
      const run = async () => block.load!(
        bindProps(mergeElementMetadata(node.props || {}), context.resolve),
        { resolve: context.resolve ?? (() => ''), signal: controller.signal },
      );
      jobs.push(
        Promise.race([run(), limit])
          .then((data) => { loaded.set(node, { data }); })
          .catch((error) => {
            warn(`Renderer: block "${block.name}" could not load its data: ${String(error)}`);
            loaded.set(node, { failed: true });
          })
          .finally(() => clearTimeout(timer)),
      );
    }
  }
  await Promise.all(jobs);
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
