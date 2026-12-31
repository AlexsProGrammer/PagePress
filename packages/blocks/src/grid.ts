// The grid settings of the Grid block and of containers that are shown as a grid

import type { BlockRules, CssDecls } from '@pagepress/types';
import { z } from 'zod';
import type { Control, Props } from './define.js';
import { decls, length, scalar, value } from './values.js';

export const gridShape = {
  gridColumns: scalar, gridColumnsTablet: scalar, gridColumnsMobile: scalar, gridRows: scalar,
  gridAreas: scalar, gridAreasTablet: scalar, gridAreasMobile: scalar,
} satisfies Record<string, z.ZodType>;

/** "3" is three equal columns; anything else is written as a CSS track list */
function tracks(input: unknown): string | undefined {
  const text = value(input);
  if (!text) return undefined;
  if (!/^\d+$/.test(text)) return text;
  const count = Math.min(Math.max(Number(text), 1), 24);
  return `repeat(${count}, minmax(0, 1fr))`;
}

/** One row of area names per line */
function areas(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const rows = input.split('\n')
    .map((row) => row.replace(/[^a-zA-Z0-9_. -]/g, '').trim())
    .filter(Boolean);
  return rows.length ? rows.map((row) => `"${row}"`).join(' ') : undefined;
}

/** The declarations of the grid on the desktop, and what narrower screens change */
export function gridRules(props: Props, defaults: { columns?: number; tablet?: number; mobile?: number } = {}): {
  root: CssDecls;
  media: NonNullable<BlockRules['media']>;
} {
  const narrow = (columns: unknown, names: unknown) => decls({
    'grid-template-columns': tracks(columns),
    'grid-template-areas': areas(names),
  });
  return {
    root: decls({
      'grid-template-columns': tracks(props.gridColumns ?? defaults.columns),
      'grid-template-rows': tracks(props.gridRows),
      'grid-template-areas': areas(props.gridAreas),
      'gap': props.gap === undefined ? undefined : length(props.gap),
    }),
    media: {
      tablet: { root: narrow(props.gridColumnsTablet ?? defaults.tablet, props.gridAreasTablet) },
      mobile: { root: narrow(props.gridColumnsMobile ?? defaults.mobile, props.gridAreasMobile) },
    },
  };
}

const isGrid = (props: Props) => props.display === undefined || props.display === 'grid';

export function gridControls(showIf: (props: Props) => boolean = isGrid): Record<string, Control> {
  const columns = (label: string): Control => ({ type: 'text', label, showIf, placeholder: '3 or 2fr 1fr' });
  const names = (label: string): Control => ({
    type: 'code', label, showIf, hint: () => 'One row per line, such as "header header". Give elements an area under Style → Effects',
  });
  return {
    gridColumns: { ...columns('Columns'), group: 'Grid' },
    gridColumnsTablet: columns('Columns on tablets'),
    gridColumnsMobile: columns('Columns on phones'),
    gridRows: { type: 'text', label: 'Rows', showIf, placeholder: 'auto, or 2, or 100px auto' },
    gridAreas: names('Areas'),
    gridAreasTablet: names('Areas on tablets'),
    gridAreasMobile: names('Areas on phones'),
  };
}
