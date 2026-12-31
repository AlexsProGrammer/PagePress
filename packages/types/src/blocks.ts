// PagePress v0.0.46 - 2026-12-31
// Values and shared CSS that the blocks, the builder and repair scripts use.
// The blocks themselves are in @pagepress/blocks

type Props = Record<string, unknown>;

// ─── Values ────────────────────────────────────────────────────────────

/** `level` is stored as 2 or as "h2" */
export function headingLevel(level: unknown): 1 | 2 | 3 | 4 | 5 | 6 {
  const number = Math.round(Number(String(level ?? '').replace(/^h/i, '')));
  return (number >= 1 && number <= 6 ? number : 2) as 1 | 2 | 3 | 4 | 5 | 6;
}

/** An icon size such as 24, "24" or "24px" as a number */
export function iconPixels(size: unknown, fallback: number): number {
  const number = parseInt(String(size ?? ''), 10);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

/** Uploads stored with the address of the development server */
export function localUploadUrl(url: string): string {
  return url.replace(/^https?:\/\/localhost:3000(?=\/uploads\/)/, '');
}

// ─── Shared CSS ────────────────────────────────────────────────────────

/** Classes that blocks and rich text use. `scope` limits them to the builder's canvas */
export function contentCss(scope = ''): string {
  const s = scope ? `${scope} ` : '';
  return [
    `${s}.pp-wrap { display: inline-block; position: relative; }`,
    `${s}.pp-wrap-full { display: block; }`,
    `${s}.pp-rich ul { list-style: disc; padding-left: 1.5em; }`,
    `${s}.pp-rich ol { list-style: decimal; padding-left: 1.5em; }`,
    `${s}.pp-rich blockquote { border-left: 3px solid hsl(0 0% 89.8%); padding-left: 1em; }`,
    `${s}a.underline { text-decoration: underline; }`,
    `${s}a.text-blue-600 { color: oklch(54.6% 0.245 262.881); }`,
    `${s}a.text-blue-600:hover { color: oklch(42.4% 0.199 265.638); }`,
  ].join('\n');
}

// ─── Old defaults ──────────────────────────────────────────────────────

/** What new blocks used to store. Such a value hides the theme */
const OLD_BLOCK_DEFAULTS: Record<string, Props> = {
  Container: { padding: 16 },
  Section: { maxWidth: '1200px' },
  Text: { color: '#000000', fontSize: 16, lineHeight: 1.5 },
  Heading: { color: '#000000' },
  Button: { borderRadius: 6 },
  Link: { color: '#3b82f6', hoverColor: '#2563eb', fontSize: '16px' },
  Icon: { color: '#000000' },
  IconBox: { iconColor: '#3b82f6', headingColor: '#000000', textColor: '#6b7280' },
  List: { color: '#000000', fontSize: '16px', lineHeight: '1.6' },
};

/**
 * Let stored content follow the theme: remove the values that equal an old default of their
 * block. A value chosen on purpose that happens to be the same is removed too, so this only
 * runs when asked for (`repair-pages --follow-theme`)
 */
export function followThemeDefaults<T>(content: T): { content: T; changed: number } {
  let changed = 0;
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (typeof value !== 'object' || value === null) return value;
    const copy = Object.fromEntries(Object.entries(value as Props).map(([key, child]) => [key, visit(child)])) as Props;
    const type = (copy.type as { resolvedName?: unknown } | undefined)?.resolvedName ?? copy.type;
    if (typeof type !== 'string' || !Object.hasOwn(OLD_BLOCK_DEFAULTS, type) || !copy.props) return copy;

    const props = { ...(copy.props as Props) };
    const before = Object.keys(props).length;
    for (const [name, old] of Object.entries(OLD_BLOCK_DEFAULTS[type]!)) {
      if (props[name] === old) delete props[name];
    }
    if (Object.keys(props).length !== before) {
      changed++;
      copy.props = props;
    }
    return copy;
  };
  const result = visit(content) as T;
  return { content: changed ? result : content, changed };
}
