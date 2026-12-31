// Animations of elements when they come into view, and small helpers of the advanced blocks

export const ANIMATIONS = ['fade', 'slide-up', 'slide-left', 'slide-right', 'zoom'] as const;
export type AnimationType = typeof ANIMATIONS[number];

export interface ElementAnimation {
  type: AnimationType;
  /** Milliseconds */
  delay: number;
}

export const MAX_ANIMATION_DELAY = 5000;

/** The stored setting, if it is usable */
export function elementAnimation(value: unknown): ElementAnimation | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, delay } = value as { type?: unknown; delay?: unknown };
  if (!(ANIMATIONS as readonly unknown[]).includes(type)) return null;
  const ms = Number(delay ?? 0);
  return { type: type as AnimationType, delay: Number.isFinite(ms) ? Math.min(Math.max(ms, 0), MAX_ANIMATION_DELAY) : 0 };
}

export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLUMNS = 20;

/** CSV or semicolon separated text as rows. Quoted cells may hold the separator, quotes and line breaks */
export function parseCsv(text: string, limits: { rows?: number; columns?: number } = {}): string[][] {
  const { rows: maxRows = MAX_TABLE_ROWS, columns: maxColumns = MAX_TABLE_COLUMNS } = limits;
  const input = text.replace(/^\uFEFF/, '');
  const firstLine = input.split(/\r?\n/, 1)[0] ?? '';
  const count = (mark: string) => firstLine.split(mark).length;
  const separator = [',', ';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best), ',');

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (input[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === separator) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length) rows.push([...row, cell]);

  // Every row as wide as the widest one, within the limits
  const limited = rows.slice(0, maxRows);
  const width = Math.min(limited.reduce((widest, r) => Math.max(widest, r.length), 0), maxColumns);
  return limited.map((r) => Array.from({ length: width }, (_v, i) => r[i] ?? ''));
}
