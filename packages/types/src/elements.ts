// PagePress v0.0.30 - 2026-12-30
// ID, classes, attributes and content of an element, as the builder and the public renderer write them

type Props = Record<string, unknown>;

function isObject(value: unknown): value is Props {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ─── Metadata ──────────────────────────────────────────────────────────

/**
 * Some inspector tabs used to write `props.elementMetadata`. Move it into `props.metadata`;
 * where both have a value, `metadata` wins. Returns the same object if there is nothing to move
 */
export function mergeElementMetadata(props: Props): Props {
  if (!('elementMetadata' in props)) return props;
  const { elementMetadata, ...rest } = props;
  if (!isObject(elementMetadata)) return rest;

  const current = isObject(rest.metadata) ? rest.metadata : {};
  const defined = Object.fromEntries(Object.entries(current).filter(([, v]) => v !== undefined && v !== ''));
  return { ...rest, metadata: { ...elementMetadata, ...defined } };
}

/** The same for stored content: a tree of elements, or a single one */
export function migrateContentMetadata<T>(content: T): { content: T; changed: number } {
  let changed = 0;
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!isObject(value)) return value;
    const copy = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    if (copy.type !== undefined && isObject(copy.props) && 'elementMetadata' in copy.props) {
      copy.props = mergeElementMetadata(copy.props);
      changed++;
    }
    return copy;
  };
  const result = visit(content) as T;
  return { content: changed ? result : content, changed };
}

// ─── ID, classes, attributes ───────────────────────────────────────────

/** Letters, digits, `_` and `-`, so an ID is safe in HTML and in a CSS selector */
export function safeId(id: unknown): string {
  return typeof id === 'string' ? id.replace(/[^\p{L}\p{N}_-]/gu, '') : '';
}

export function elementDomId(nodeId: string, props: Props): string {
  const metadata = props.metadata as { elementId?: unknown } | undefined;
  return safeId(metadata?.elementId) || `pp-${safeId(nodeId)}`;
}

const ATTR_NAME = /^[a-zA-Z][a-zA-Z0-9:_.-]*$/;

/**
 * Whether an attribute name can run code: event handlers, inline documents,
 * or a name that could break out of the tag
 */
export function isDangerousAttrName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    !ATTR_NAME.test(name) ||
    lower.startsWith('on') ||
    lower === 'srcdoc' ||
    lower === 'dangerouslysetinnerhtml'
  );
}

/** Attribute names that may be written to a page. `id` and `style` are set by the renderer. */
export function safeAttrName(name: unknown): name is string {
  if (typeof name !== 'string' || isDangerousAttrName(name)) return false;
  const lower = name.toLowerCase();
  return lower !== 'id' && lower !== 'style';
}

function customAttributes(props: Props): Array<{ name: unknown; value: unknown }> {
  const metadata = props.metadata as { customAttributes?: unknown } | undefined;
  return Array.isArray(metadata?.customAttributes) ? metadata.customAttributes.filter(isObject) as Array<{ name: unknown; value: unknown }> : [];
}

/** Custom attributes by name, without `class`, which `elementClasses` includes */
export function elementAttributes(props: Props): Record<string, string> {
  return Object.fromEntries(
    customAttributes(props)
      .filter((a): a is { name: string; value: unknown } => safeAttrName(a.name) && a.name.toLowerCase() !== 'class')
      .map((a) => [a.name, String(a.value ?? '')]),
  );
}

/** The element's class field, its applied classes and a custom `class` attribute */
export function elementClasses(props: Props): string {
  const applied = (props.metadata as { appliedClasses?: unknown } | undefined)?.appliedClasses;
  const all = [
    props.className,
    ...(Array.isArray(applied) ? applied : []),
    ...customAttributes(props).filter((a) => String(a.name).toLowerCase() === 'class').map((a) => a.value),
  ];
  return all
    .flatMap((value) => (typeof value === 'string' ? value.split(/\s+/) : []))
    .filter(Boolean)
    .join(' ');
}

// ─── Content ───────────────────────────────────────────────────────────

/**
 * Rich text for a heading, which may not contain paragraphs: they become line breaks.
 * Pass sanitised HTML
 */
export function headingHtml(html: string): string {
  const align = /^\s*<p[^>]*style="[^"]*text-align:\s*(left|center|right|justify)/i.exec(html)?.[1];
  const inline = html
    .replace(/<\/p>\s*<p(\s[^>]*)?>/gi, '<br>')
    .replace(/<\/?p(\s[^>]*)?>/gi, '');
  return align ? `<span style="display: block; text-align: ${align}">${inline}</span>` : inline;
}

export type VideoSource =
  | { kind: 'embed'; src: string; title: string }
  | { kind: 'file'; src: string }
  | { kind: 'invalid'; message: string };

/** The video a Video block shows. The defaults are those of the block */
export function videoSource(props: Props): VideoSource {
  const source = props.source ?? 'youtube';
  const url = typeof props.url === 'string' ? props.url : 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  if (source !== 'youtube' && source !== 'vimeo') return { kind: 'file', src: url };

  const params = new URLSearchParams();
  if (props.autoplay) params.set('autoplay', '1');
  if (props.muted) params.set(source === 'youtube' ? 'mute' : 'muted', '1');
  if (props.loop) params.set('loop', '1');
  if (source === 'youtube' && props.controls === false) params.set('controls', '0');
  const query = params.toString() ? `?${params.toString()}` : '';

  if (source === 'youtube') {
    const id = /(?:youtu\.be\/|\/v\/|\/u\/\w\/|embed\/|watch\?v=|&v=)([\w-]{11})(?![\w-])/.exec(url)?.[1];
    return id
      ? { kind: 'embed', src: `https://www.youtube.com/embed/${id}${query}`, title: 'YouTube video' }
      : { kind: 'invalid', message: 'Invalid YouTube URL' };
  }
  const id = /vimeo\.com\/(?:.*\/)?(\d+)/.exec(url)?.[1];
  return id
    ? { kind: 'embed', src: `https://player.vimeo.com/video/${id}${query}`, title: 'Vimeo video' }
    : { kind: 'invalid', message: 'Invalid Vimeo URL' };
}
