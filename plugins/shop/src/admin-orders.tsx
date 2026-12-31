import { t } from '@pagepress/plugin-sdk/admin';
// Orders in the admin: list with filters, detail with history, notes, tracking and a print view

import { useCallback, useEffect, useState } from 'react';
import { Button, Input, ListSkeleton, PageHeader, Pagination, toast } from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import type { OrderDetail, OrderList } from './api.js';
import { decimalsOf, formatMoney, parseAmount } from './money.js';
import { STATUSES, TRANSITIONS, type OrderStatus } from './states.js';

type Api = AdminPluginContext['api'];
const failed = (error: Error) => toast.error(error.message);
const when = (value: string | number | null) => (value === null ? '' : new Date(typeof value === 'number' ? value * 1000 : value).toLocaleString());

/** A window of its own with only the order, built from text, never HTML */
function print(detail: OrderDetail): void {
  const win = window.open('', '_blank');
  if (!win) return void toast.error(t('Allow pop-ups to print'));
  const { order, items } = detail;
  const doc = win.document;
  doc.title = `Order ${order.number}`;
  const add = (tag: string, text: string, parent: HTMLElement = doc.body) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    return parent.appendChild(node);
  };
  const money = (amount: number) => formatMoney({ amount, currency: order.currency });
  add('h1', `Order ${order.number}`);
  add('p', when(order.createdAt));
  const address = order.shippingAddress;
  for (const line of [order.name, address.street, `${address.zip} ${address.city}`, address.country]) add('div', line);
  const table = add('table', '');
  for (const item of items) {
    const row = add('tr', '', table);
    for (const cell of [`${item.quantity} ×`, `${item.title}${item.label ? ` (${item.label})` : ''}`, item.sku ?? '', money(item.lineTotal)]) add('td', cell, row);
  }
  if (order.discountTotal) add('p', `Discount (${order.couponCode}): -${money(order.discountTotal)}`);
  if (order.shippingLabel) add('p', `${order.shippingLabel}: ${money(order.shippingTotal)}`);
  for (const rate of order.tax?.rates ?? []) add('p', `VAT ${rate.rate / 100}%: ${money(rate.tax)}`);
  add('p', `Total: ${money(order.total)}`);
  if (order.customerNote) add('p', `Note: ${order.customerNote}`);
  win.print();
}

function Detail({ api, id, back }: { api: Api; id: string; back: () => void }) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [note, setNote] = useState('');
  const [parcel, setParcel] = useState({ carrier: '', tracking: '' });
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [back_, setBack] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const show = useCallback((data: OrderDetail) => setDetail(data), []);
  useEffect(() => { api.get<OrderDetail>(`/orders/${id}`).then(show, failed); }, [api, id, show]);
  if (!detail) return <ListSkeleton />;
  const { order, items, history, manual, payment, parcels, refunds, documents } = detail;
  const left = order.total - refunds.reduce((sum, one) => sum + one.amount, 0);
  const money = (amount: number) => formatMoney({ amount, currency: order.currency });

  const send = async (path: string, body: object) => {
    setBusy(true);
    try {
      show(await api.post<OrderDetail>(`/orders/${id}/${path}`, body));
      return true;
    } catch (error) {
      failed(error as Error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const next = TRANSITIONS[order.status].filter((to) => to !== 'refunded' && (to !== 'paid' || manual)
    && (to !== 'cancelled' || manual || order.status === 'pending'));
  const address = order.shippingAddress;
  const paid = !['pending', 'cancelled', 'refunded'].includes(order.status);

  const refund = () => {
    const value = amount.trim() ? parseAmount(amount, decimalsOf(order.currency)) : left;
    if (value === null || value <= 0 || value > left) return void toast.error(t('Enter an amount up to {{value}}', { value: money(left) }));
    const restock = items.flatMap((item) => (Number(back_[item.id]) > 0 ? [{ itemId: item.id, quantity: Number(back_[item.id]) }] : []));
    if (!window.confirm(t('Refund {{value}}?', { value: money(value) }))) return;
    void send('refund', { amount: value, reason: reason.trim() || undefined, ...(restock.length && { restock }) })
      .then((ok) => { if (ok) { setAmount(''); setReason(''); setBack({}); } });
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Order {{number}}', { number: order.number })} description={`${order.status} · ${when(order.createdAt)}`}>
        <Button type="button" variant="outline" onClick={back}>{t('All orders')}</Button>
        <Button type="button" variant="outline" onClick={() => print(detail)}>{t('Print')}</Button>
      </PageHeader>
      {order.attention && <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">{order.attention}</p>}
      <div className="grid gap-6 text-sm md:grid-cols-2">
        <section aria-label={t('Customer')}>
          <h2 className="font-medium">{t('Customer')}</h2>
          {order.company && <p>{order.company}</p>}{order.vatId && <p>{t('VAT ID: {{vatId}}', { vatId: order.vatId })}</p>}
          <p>{order.name}</p><p>{order.email}</p><p>{order.phone}</p>
          <p>{address.street}</p><p>{`${address.zip} ${address.city}, ${address.country}`}</p>
          {order.billingAddress && <p>{t('Invoice to: {{name}}, {{street}}, {{zip}} {{city}}', { name: order.billingAddress.name, street: order.billingAddress.street, zip: order.billingAddress.zip, city: order.billingAddress.city })}</p>}
          {order.customerNote && <p>{t('Note: {{customerNote}}', { customerNote: order.customerNote })}</p>}
        </section>
        <section aria-label={t('Payment')}>
          <h2 className="font-medium">{t('Payment')}</h2>
          <p>{detail.paymentLabel}</p>
          <p>{payment ? `${payment.status} · ${payment.reference}` : t('Not started')}</p>
        </section>
      </div>
      <table className="w-full text-sm">
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-b">
              <td className="py-2">{`${item.quantity} ×`}</td><td>{`${item.title}${item.label ? ` (${item.label})` : ''}`}</td>
              <td>{item.sku}</td><td className="text-right">{money(item.lineTotal)}</td>
            </tr>
          ))}
          {order.discountTotal > 0 && <tr><td colSpan={3} className="py-2">{t('Discount ({{couponCode}})', { couponCode: order.couponCode })}</td><td className="text-right">{`-${money(order.discountTotal)}`}</td></tr>}
          {order.shippingLabel && <tr><td colSpan={3} className="py-2">{order.shippingLabel}</td><td className="text-right">{money(order.shippingTotal)}</td></tr>}
          <tr className="font-medium"><td colSpan={3}>{t('Total')}</td><td className="text-right">{money(order.total)}</td></tr>
          {order.tax?.rates.filter((rate) => rate.tax > 0).map((rate) => (
            <tr key={rate.rate}><td colSpan={3}>{t('VAT {{value}}%', { value: rate.rate / 100 })}</td><td className="text-right">{money(rate.tax)}</td></tr>
          ))}
          {left < order.total && <tr><td colSpan={3}>{t('Refunded')}</td><td className="text-right">{money(order.total - left)}</td></tr>}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2">
        {next.map((to) => (
          <Button key={to} type="button" loading={busy} variant={to === 'cancelled' ? 'destructive' : 'default'}
            onClick={() => void send('status', { status: to })}>{t('Mark as {{to}}', { to: to })}</Button>
        ))}
      </div>
      {TRANSITIONS[order.status].includes('refunded') && left > 0 && (
        <section aria-label={t('Refund')} className="space-y-2 text-sm">
          <h2 className="font-medium">{t('Refund')}</h2>
          <div className="flex flex-wrap gap-2">
            <Input className="w-40" aria-label={t('Refund amount')} inputMode="decimal" placeholder={t('All: {{value}}', { value: money(left) })} value={amount} onChange={(event) => setAmount(event.target.value)} />
            <Input aria-label={t('Refund reason')} placeholder={t('Reason, shown on the correction')} value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
          {items.filter((item) => item.reserved && item.quantity > item.restocked).map((item) => (
            <label key={item.id} className="flex items-center gap-2">
              <Input className="w-20" type="number" min={0} max={item.quantity - item.restocked} value={back_[item.id] ?? ''} placeholder="0"
                aria-label={t('Return {{title}} to stock', { title: item.title })} onChange={(event) => setBack({ ...back_, [item.id]: event.target.value })} />
              {t('of {{value}} × {{title}} back to stock', { value: item.quantity - item.restocked, title: item.title })}
            </label>
          ))}
          <p className="text-muted-foreground">{t('A full refund of an order that is not sent returns everything to stock when nothing is entered.')}</p>
          <Button type="button" variant="destructive" loading={busy} onClick={refund}>{t('Refund')}</Button>
        </section>
      )}
      <section aria-label={t('Invoices')} className="space-y-2 text-sm">
        <h2 className="font-medium">{t('Invoices')}</h2>
        <ul>
          {documents.map((one) => (
            <li key={one.id} className="flex gap-3">
              <span>{`${one.kind === 'credit' ? 'Correction' : 'Invoice'} ${one.label}`}</span>
              <a className="underline" href={`/pp-admin/api/x/shop/invoices/${one.id}/pdf`}>{t('PDF')}</a>
              {one.electronic && <a className="underline" href={`/pp-admin/api/x/shop/invoices/${one.id}/xml`}>{t('XRechnung')}</a>}
            </li>
          ))}
        </ul>
        {!documents.length && paid && <Button type="button" variant="outline" loading={busy} onClick={() => void send('invoice', {})}>{t('Create invoice')}</Button>}
        {paid && items.some((item) => item.delivery === 'digital') && (
          <Button type="button" variant="outline" loading={busy} onClick={() => void send('downloads', {}).then((ok) => ok && toast.success(t('Links sent')))}>{t('Send new download links')}</Button>
        )}
      </section>
      <section aria-label={t('Parcels')} className="space-y-2 text-sm">
        <h2 className="font-medium">{t('Parcels')}</h2>
        <ul>
          {parcels.map((one) => (
            <li key={one.id} className="flex items-center gap-2">
              <span>{`${one.carrier} ${one.tracking}`}</span>
              <Button type="button" variant="ghost" onClick={() => void send('parcels/remove', { parcelId: one.id })}>{t('Remove')}</Button>
            </li>
          ))}
        </ul>
        <form className="flex flex-wrap gap-2" onSubmit={(event) => {
          event.preventDefault();
          void send('parcels', parcel).then((ok) => ok && setParcel({ carrier: '', tracking: '' }));
        }}>
          <Input className="w-40" aria-label={t('Carrier')} placeholder={t('Carrier')} value={parcel.carrier} onChange={(event) => setParcel({ ...parcel, carrier: event.target.value })} />
          <Input aria-label={t('Tracking number')} placeholder={t('Tracking number')} value={parcel.tracking} onChange={(event) => setParcel({ ...parcel, tracking: event.target.value })} />
          <Button type="submit" variant="outline" disabled={!parcel.tracking.trim()}>{t('Add parcel')}</Button>
        </form>
      </section>
      <section aria-label={t('History')} className="space-y-2 text-sm">
        <h2 className="font-medium">{t('History')}</h2>
        <ul>
          {history.map((entry) => <li key={entry.id}>{`${when(entry.createdAt)} · ${entry.text}${entry.userName ? ` (${entry.userName})` : ''}`}</li>)}
        </ul>
        <form className="flex gap-2" onSubmit={(event) => {
          event.preventDefault();
          void send('notes', { text: note }).then((ok) => ok && setNote(''));
        }}>
          <Input aria-label={t('Note')} placeholder={t('Note, only for you')} value={note} onChange={(event) => setNote(event.target.value)} />
          <Button type="submit" variant="outline" disabled={!note.trim()}>{t('Add note')}</Button>
        </form>
      </section>
    </div>
  );
}

export function OrdersPage({ api }: { api: Api }) {
  const [list, setList] = useState<OrderList | null>(null);
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (open) return;
    const query = new URLSearchParams({ page: String(page), ...(status && { status }), ...(search && { search }) });
    api.get<OrderList>(`/orders?${query}`).then(setList, failed);
  }, [api, status, search, page, open]);

  if (open) return <Detail api={api} id={open} back={() => setOpen(null)} />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('Orders')} />
      <div className="flex flex-wrap gap-2">
        <select aria-label={t('Status')} className="h-9 rounded-md border bg-background px-2 text-sm" value={status}
          onChange={(event) => { setStatus(event.target.value as OrderStatus | ''); setPage(1); }}>
          <option value="">{t('All states')}</option>
          {STATUSES.map((one) => <option key={one} value={one}>{one}</option>)}
        </select>
        <Input aria-label={t('Search')} placeholder={t('Number, name or email')} value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      </div>
      {!list ? <ListSkeleton /> : list.orders.length === 0 ? <p className="text-sm text-muted-foreground">{t('No orders found.')}</p> : (
        <table className="w-full text-left text-sm">
          <thead><tr><th>{t('Order')}</th><th>{t('Date')}</th><th>{t('Customer')}</th><th>{t('Status')}</th><th className="text-right">{t('Total')}</th></tr></thead>
          <tbody>
            {list.orders.map((order) => (
              <tr key={order.id} className="border-b">
                <td className="py-2">
                  <button type="button" className="underline" onClick={() => setOpen(order.id)}>{t('Order {{number}}', { number: order.number })}</button>
                  {order.attention && <span className="ml-2 text-destructive">!</span>}
                </td>
                <td>{when(order.createdAt)}</td><td>{order.name}</td><td>{order.status}</td>
                <td className="text-right">{formatMoney({ amount: order.total, currency: order.currency })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list && <Pagination page={list.page} totalPages={list.totalPages} onChange={setPage} />}
    </div>
  );
}
