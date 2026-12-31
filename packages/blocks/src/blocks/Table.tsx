// A table from rows of cells, which are edited in the builder or imported from CSV

import { z } from 'zod';
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, colorRef } from '@pagepress/types';
import { defineBlock, type Props, type ViewProps } from '../define.js';
import { flag, scalar, textProp } from '../values.js';

const DEFAULT_ROWS = [['Name', 'Price'], ['First item', '10'], ['Second item', '20']];

export function tableRows(props: Props): string[][] {
  if (!Array.isArray(props.rows)) return DEFAULT_ROWS;
  return props.rows.slice(0, MAX_TABLE_ROWS)
    .filter(Array.isArray)
    .map((row: unknown[]) => row.slice(0, MAX_TABLE_COLUMNS).map((cell) => (typeof cell === 'string' || typeof cell === 'number' ? String(cell) : '')));
}

function View({ props, attrs, overlay }: ViewProps) {
  const rows = tableRows(props);
  const header = props.header !== false && rows.length > 0;
  const body = header ? rows.slice(1) : rows;
  const caption = textProp(props.caption, '');
  return (
    // Focusable, so that a wide table can be scrolled with the keyboard
    <div {...attrs} tabIndex={0} role="region" aria-label={caption || 'Table'}>
      {overlay}
      <table>
        {caption && <caption>{caption}</caption>}
        {header && <thead><tr>{rows[0]!.map((cell, i) => <th key={i} scope="col">{cell}</th>)}</tr></thead>}
        <tbody>
          {body.map((row, r) => <tr key={r}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

const cell = { 'padding': '8px 12px', 'border': `1px solid ${colorRef('border')}`, 'text-align': 'left', 'vertical-align': 'top' };

export const Table = defineBlock({
  name: 'Table',
  version: 1,
  label: 'Table',
  icon: 'Table',
  category: 'basic',
  palette: { id: 'table', description: 'Rows and columns, also from CSV' },
  defaults: { rows: DEFAULT_ROWS, header: true, caption: '', className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined },
  schema: z.object({ rows: z.array(z.array(z.union([z.string(), z.number()]))).nullish(), header: flag, caption: scalar, className: scalar }),
  controls: {
    caption: { type: 'text', label: 'Caption', placeholder: 'What the table shows' },
    header: { type: 'switch', label: 'First row is the heading', fallback: true },
  },
  accepts: false,
  css: () => ({
    root: { 'width': '100%', 'overflow-x': 'auto' },
    parts: {
      ' > table': { 'width': '100%', 'border-collapse': 'collapse' },
      ' > table > caption': { 'text-align': 'left', 'padding': '4px 0', 'font-weight': '600' },
      ' th': cell,
      ' td': cell,
    },
  }),
  View,
});
