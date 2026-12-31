import { t } from '@pagepress/plugin-sdk/admin';
// Sales by time, product and country, and the file for the accounting

import { useEffect, useState } from 'react';
import { Button, Input, ListSkeleton, PageHeader, toast } from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import { formatMoney } from './money.js';
import type { ReportRow } from './reports.js';

type Api = AdminPluginContext['api'];
const failed = (error: Error) => toast.error(error.message);
const day = (date: Date) => date.toISOString().slice(0, 10);

export function ReportsPage({ api }: { api: Api }) {
  const [from, setFrom] = useState(() => `${day(new Date()).slice(0, 4)}-01-01`);
  const [to, setTo] = useState(() => day(new Date()));
  const [by, setBy] = useState('month');
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  useEffect(() => {
    if (from && to) api.get<ReportRow[]>(`/reports?${new URLSearchParams({ from, to, by })}`).then(setRows, failed);
  }, [api, from, to, by]);

  const download = () => {
    api.get<{ csv: string }>(`/reports/accounting?${new URLSearchParams({ from, to })}`).then(({ csv }) => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      link.download = `accounting-${from}-${to}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    }, failed);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('Reports')} description={t('Paid orders, by the day they were made (UTC)')}>
        <Button type="button" variant="outline" onClick={download}>{t('Export for accounting (CSV)')}</Button>
      </PageHeader>
      <div className="flex flex-wrap gap-2">
        <Input className="w-40" type="date" aria-label={t('From')} value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input className="w-40" type="date" aria-label={t('To')} value={to} onChange={(e) => setTo(e.target.value)} />
        <select aria-label={t('Group by')} className="h-9 rounded-md border bg-background px-2 text-sm" value={by} onChange={(e) => setBy(e.target.value)}>
          {['day', 'month', 'product', 'country'].map((one) => <option key={one} value={one}>{one}</option>)}
        </select>
      </div>
      {!rows ? <ListSkeleton /> : !rows.length ? <p className="text-sm text-muted-foreground">{t('No sales in this time.')}</p> : (
        <table className="w-full text-left text-sm">
          <thead><tr><th>{by}</th><th>{by === 'product' ? t('Items') : t('Orders')}</th><th>{t('Sales')}</th><th>{t('Tax')}</th><th>{t('Refunded')}</th></tr></thead>
          <tbody>
            {rows.map((row) => {
              const money = (amount: number) => formatMoney({ amount, currency: row.currency });
              return (
                <tr key={`${row.key}-${row.currency}`} className="border-b">
                  <td className="py-1">{row.key}</td><td>{row.count}</td><td>{money(row.gross)}</td><td>{money(row.tax)}</td>
                  <td>{by === 'product' ? '–' : money(row.refunded)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
