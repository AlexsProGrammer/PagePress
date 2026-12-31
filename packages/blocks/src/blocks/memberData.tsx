// Blocks that show and change entries: table, detail, form, buttons, number and chart. The server only
// gives them what the visitor may see

import { z } from 'zod';
import { defineBlock, type Control, type Props, type ViewProps } from '../define.js';
import { scalar, textProp } from '../values.js';
import { AccountForm, FieldInput, Messages, accountCss, type AccountData, type AccountFieldData } from './account.js';

const common = { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined };

export interface MemberDataResult {
  personal: true;
  /** Set when there is nothing to show, such as for a visitor without rights */
  empty?: string;
  form?: AccountData;
  table?: {
    columns: Array<{ key: string; label: string; sortHref?: string; sorted?: 'asc' | 'desc' }>;
    rows: Array<{ id: string; href: string; cells: string[] }>;
    search?: string;
    page: number;
    totalPages: number;
    previous?: string;
    next?: string;
  };
  detail?: { title: string; values: Array<{ label: string; text: string }> };
  entryForm?: { type: string; entry: string; title?: string; fields: Array<AccountFieldData & { value?: unknown }> };
  actions?: { type: string; entry: string; editHref?: string; canDelete: boolean; after: string };
  stat?: { value: string };
  chart?: Array<{ label: string; value: number }>;
}

const resultOf = (data: unknown) => data as MemberDataResult | undefined;

const text = (label: string, placeholder?: string): Control => ({ type: 'text', label, ...(placeholder && { placeholder }) });
const mine: Control = { type: 'switch', label: 'Only the member’s own' };
const type = text('Content type', 'ticket');

function dataBlock(options: {
  name: string; label: string; icon: string; id: string; description: string; defaults: Props;
  controls: Record<string, Control>; css?: Record<string, Record<string, string>>;
  View: (props: ViewProps & { data?: unknown }) => React.ReactNode;
}) {
  const view = options.id.replace('member-', '');
  return defineBlock({
    name: options.name, version: 1, label: options.label, icon: options.icon, category: 'advanced',
    palette: { id: options.id, description: options.description },
    defaults: { type: '', ...options.defaults, ...common },
    schema: z.object(Object.fromEntries(Object.keys(options.defaults).concat('type').map((key) => [key, key === 'mine' || key === 'search' ? z.boolean() : scalar]))),
    controls: { type, ...options.controls },
    accepts: false,
    css: () => ({ ...accountCss, parts: { ...accountCss.parts, ...options.css } }),
    load: async (props, ctx) => ctx.source?.('memberData', { ...props, view }),
    View: options.View,
  });
}

/** What every one of these blocks shows when there is no data */
function shell({ attrs, overlay }: ViewProps, result: MemberDataResult | undefined, name: string, children: () => React.ReactNode) {
  return (
    <div {...attrs}>
      {overlay}
      {!result ? <p>{name}</p> : result.empty ? <p>{result.empty}</p> : children()}
    </div>
  );
}

export const DataTable = dataBlock({
  name: 'DataTable', label: 'Data Table', icon: 'Table2', id: 'member-table', description: 'Entries as a table with search and sorting',
  defaults: { columns: 'title', mine: false, search: true, limit: 20, linkPath: '' },
  controls: {
    columns: text('Columns', 'title,status'), mine, search: { type: 'switch', label: 'Search field' },
    limit: { type: 'number', label: 'Rows per page', min: 1, max: 100, step: 1 }, linkPath: text('Detail page', '/ticket'),
  },
  css: {
    ' table': { width: '100%', 'border-collapse': 'collapse' },
    ' th, td': { padding: '8px', 'border-bottom': '1px solid #e5e7eb', 'text-align': 'left' },
  },
  View: (props) => {
    const result = resultOf(props.data);
    return shell(props, result, 'Data Table', () => {
      const table = result!.table!;
      return (
        <>
          {table.search !== undefined && (
            <form method="get" role="search">
              <input type="search" name="dt_q" defaultValue={table.search} aria-label="Search" />
              <button type="submit" className="pp-account-button">Search</button>
            </form>
          )}
          <table>
            <thead>
              <tr>{table.columns.map((column) => (
                <th key={column.key} scope="col" aria-sort={column.sorted && (column.sorted === 'asc' ? 'ascending' : 'descending')}>
                  {column.sortHref ? <a href={column.sortHref}>{column.label}</a> : column.label}
                </th>
              ))}</tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.id}>{row.cells.map((cell, index) => (
                  <td key={index}>{index === 0 && row.href ? <a href={row.href}>{cell}</a> : cell}</td>
                ))}</tr>
              ))}
            </tbody>
          </table>
          {table.rows.length === 0 && <p>Nothing was found.</p>}
          {table.totalPages > 1 && (
            <nav aria-label="Pages">
              {table.previous && <a href={table.previous} rel="prev">Previous </a>}
              <span>{table.page} / {table.totalPages}</span>
              {table.next && <a href={table.next} rel="next"> Next</a>}
            </nav>
          )}
        </>
      );
    });
  },
});

export const DataDetail = dataBlock({
  name: 'DataDetail', label: 'Entry Details', icon: 'FileText', id: 'member-detail', description: 'The fields of one entry',
  defaults: { fields: '' },
  controls: { fields: text('Fields', 'message,status') },
  css: { ' dt': { 'font-weight': '700' }, ' dd': { margin: '0 0 12px', 'white-space': 'pre-line' } },
  View: (props) => {
    const result = resultOf(props.data);
    return shell(props, result, 'Entry Details', () => (
      <>
        <h2>{result!.detail!.title}</h2>
        <dl>{result!.detail!.values.map((value) => <div key={value.label}><dt>{value.label}</dt><dd>{value.text}</dd></div>)}</dl>
      </>
    ));
  },
});

export const EntryForm = dataBlock({
  name: 'EntryForm', label: 'Entry Form', icon: 'SquarePen', id: 'member-form', description: 'Members create or change an entry',
  defaults: { mode: 'create', buttonLabel: '' },
  controls: {
    mode: { type: 'select', label: 'The form', options: [{ value: 'create', label: 'Creates an entry' }, { value: 'edit', label: 'Changes an entry' }] },
    buttonLabel: text('Text of the button'),
  },
  View: (props) => {
    const result = resultOf(props.data);
    return shell(props, result, 'Entry Form', () => {
      const { entryForm, form } = result!;
      return (
        <>
          <Messages notice={form!.notice} error={form!.error} />
          <AccountForm action={`entries/${entryForm!.type}${entryForm!.entry ? `/${entryForm!.entry}` : ''}`} data={form} button={textProp(props.props.buttonLabel, '') || 'Save'}>
            {entryForm!.title !== undefined && (
              <label className="pp-account-field"><span>Title</span><input name="title" defaultValue={entryForm!.title} required maxLength={200} /></label>
            )}
            {entryForm!.fields.map((field) => <FieldInput key={field.key} field={field} name={field.key} value={field.value} />)}
          </AccountForm>
        </>
      );
    });
  },
});

export const EntryActions = dataBlock({
  name: 'EntryActions', label: 'Edit and Delete', icon: 'Trash2', id: 'member-actions', description: 'Buttons to change and delete an entry',
  defaults: { editPath: '', afterPath: '/' },
  controls: { editPath: text('Edit page', '/edit-ticket'), afterPath: text('After deleting go to', '/tickets') },
  View: (props) => {
    const result = resultOf(props.data);
    return shell(props, result, 'Edit and Delete', () => {
      const { actions, form } = result!;
      return (
        <>
          {actions!.editHref && <p><a href={actions!.editHref}>Edit</a></p>}
          {actions!.canDelete && (
            <details>
              <summary>Delete</summary>
              <AccountForm action={`entries/${actions!.type}/${actions!.entry}/delete`} data={{ ...form!, back: actions!.after }} button="Yes, delete" />
            </details>
          )}
        </>
      );
    });
  },
});

export const DataStat = dataBlock({
  name: 'DataStat', label: 'Number', icon: 'Hash', id: 'member-stat', description: 'How many entries, or the sum of a field',
  defaults: { label: '', field: '', mine: false },
  controls: { label: text('Label'), field: text('Sum of this number field (empty counts)'), mine },
  css: { ' strong': { display: 'block', 'font-size': '2.5rem' } },
  View: (props) => {
    const result = resultOf(props.data);
    return shell(props, result, 'Number', () => <p><strong>{result!.stat!.value}</strong>{textProp(props.props.label, '')}</p>);
  },
});

export const DataChart = dataBlock({
  name: 'DataChart', label: 'Chart', icon: 'BarChart3', id: 'member-chart', description: 'Entries counted by a field or by month',
  defaults: { label: '', groupBy: 'month', mine: false },
  controls: { label: text('Label'), groupBy: text('Group by field, or month'), mine },
  css: {
    ' .pp-chart-row': { display: 'grid', 'grid-template-columns': '8rem 1fr 3rem', gap: '8px', 'align-items': 'center', 'margin-bottom': '6px' },
    ' .pp-chart-bar': { height: '14px', background: 'var(--color-primary, #2563eb)', 'border-radius': '3px', 'min-width': '2px' },
  },
  View: (props) => {
    const result = resultOf(props.data);
    return shell(props, result, 'Chart', () => {
      const bars = result!.chart!;
      const most = Math.max(1, ...bars.map((bar) => bar.value));
      return (
        <figure style={{ margin: 0 }}>
          <figcaption>{textProp(props.props.label, '')}</figcaption>
          {bars.map((bar) => (
            <div className="pp-chart-row" key={bar.label}>
              <span>{bar.label}</span>
              <span><span className="pp-chart-bar" style={{ display: 'block', width: `${(bar.value / most) * 100}%` }} /></span>
              <span>{bar.value}</span>
            </div>
          ))}
        </figure>
      );
    });
  },
});
