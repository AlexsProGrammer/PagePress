// The cells of a Table block: a small grid to type in, and import from CSV

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { tableRows, type Props } from '@pagepress/blocks';
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, parseCsv } from '@pagepress/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { SetProp } from './ControlRenderer';
import { t } from '@/i18n';

const MAX_FILE = 500_000;

export function TableSettings({ props, setProp }: { props: Props; setProp: SetProp }) {
  const rows = tableRows(props);
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const [csv, setCsv] = useState('');
  const [error, setError] = useState('');

  const save = (next: string[][]) => setProp((p) => { p.rows = next; });
  const setCell = (r: number, c: number, text: string) => save(rows.map((row, i) => (i === r
    ? Array.from({ length: columns }, (_v, j) => (j === c ? text : (row[j] ?? '')))
    : row)));

  const load = (text: string) => {
    const parsed = parseCsv(text);
    if (parsed.length === 0) {
      setError(t('There is nothing to import'));
      return;
    }
    setError('');
    setCsv('');
    save(parsed);
  };

  return (
    <div className="space-y-3">
      <Label className="text-xs font-medium">{t('Cells')}</Label>
      <div className="max-h-72 space-y-1 overflow-auto">
        {rows.map((row, r) => (
          <div key={r} className="flex items-center gap-1">
            {Array.from({ length: columns }, (_v, c) => (
              <Input key={c} aria-label={t('Row {{value}}, column {{value2}}', { value: r + 1, value2: c + 1 })} className="h-7 min-w-20 text-xs" value={row[c] ?? ''} onChange={(e) => setCell(r, c, e.target.value)} />
            ))}
            <Button variant="ghost" size="icon-sm" aria-label={t('Delete row {{value}}', { value: r + 1 })} onClick={() => save(rows.filter((_row, i) => i !== r))}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        <Button variant="outline" size="sm" disabled={rows.length >= MAX_TABLE_ROWS} onClick={() => save([...rows, Array<string>(columns).fill('')])}>
          <Plus />{' '}{t('Row')}
        </Button>
        <Button variant="outline" size="sm" disabled={columns >= MAX_TABLE_COLUMNS} onClick={() => save(rows.map((row) => [...row, '']))}>
          <Plus />{' '}{t('Column')}
        </Button>
        <Button variant="outline" size="sm" disabled={columns <= 1} onClick={() => save(rows.map((row) => row.slice(0, columns - 1)))}>
          {t('Remove last column')}
        </Button>
      </div>
      <div className="space-y-1">
        <Label htmlFor="table-csv" className="text-xs">{t('Import from CSV (replaces the cells)')}</Label>
        <Textarea id="table-csv" className="font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={t('Name,Price\nBread,3')} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={!csv.trim()} onClick={() => load(csv)}>{t('Import text')}</Button>
          <input
            type="file" accept=".csv,.tsv,.txt,text/csv" aria-label={t('CSV file')} className="min-w-0 flex-1 text-xs"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (file.size > MAX_FILE) setError(t('The file is larger than 500 kB'));
              else void file.text().then(load);
            }}
          />
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
    </div>
  );
}
