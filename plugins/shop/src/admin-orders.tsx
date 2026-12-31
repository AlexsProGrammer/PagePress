// Orders in the admin: list with filters, detail with history, notes, tracking and a print view

import { useCallback, useEffect, useState } from 'react';
import { Button, Input, ListSkeleton, PageHeader, Pagination, toast } from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import type { OrderDetail, OrderList } from './api.js';
import { formatMoney } from './money.js';
import { STATUSES, TRANSITIONS, type OrderStatus } from './states.js';

type Api = AdminPluginContext['api'];
const failed = (error: Error) => toast.error(error.message);
const when = (value: string | number | null) => (value === null ? '' : new Date(typeof value === 'number' ? value * 1000 : value).toLocaleString());

/** A window of its own with only the order, built from text, never HTML */
function print(detail: OrderDetail): void {
  const win = window.open('', '_blank');
  if (!win) return void toast.error('Allow pop-ups to print');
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
  add('p', `${order.shippingLabel}: ${money(order.shippingTotal)}`);
  add('p', `Total: ${money(order.total)}`);
  if (order.customerNote) add('p', `Note: ${order.customerNote}`);
  win.print();
}

function Detail({ api, id, back }: { api: Api; id: string; back: () => void }) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [note, setNote] = useState('');
  const [tracking, setTracking] = useState('');
  const [busy, setBusy] = useState(false);
  const show = useCallback((data: OrderDetail) => {
    setDetail(data);
    setTracking(data.order.tracking);
  }, []);
  useEffect(() => { api.get<OrderDetail>(`/orders/${id}`).then(show, failed); }, [api, id, show]);
  if (!detail) return <ListSkeleton />;
  const { order, items, history, manual, payment } = detail;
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

  return (
    <div className="space-y-6">
      <PageHeader title={`Order ${order.number}`} description={`${order.status} · ${when(order.createdAt)}`}>
        <Button type="button" variant="outline" onClick={back}>All orders</Button>
        <Button type="button" variant="outline" onClick={() => print(detail)}>Print</Button>
      </PageHeader>
      {order.attention && <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">{order.attention}</p>}
      <div className="grid gap-6 text-sm md:grid-cols-2">
        <section aria-label="Customer">
          <h2 className="font-medium">Customer</h2>
          <p>{order.name}</p><p>{order.email}</p><p>{order.phone}</p>
          <p>{address.street}</p><p>{`${address.zip} ${address.city}, ${address.country}`}</p>
          {order.billingAddress && <p>{`Invoice to: ${order.billingAddress.name}, ${order.billingAddress.street}, ${order.billingAddress.zip} ${order.billingAddress.city}`}</p>}
          {order.customerNote && <p>{`Note: ${order.customerNote}`}</p>}
        </section>
        <section aria-label="Payment">
          <h2 className="font-medium">Payment</h2>
          <p>{detail.paymentLabel}</p>
          <p>{payment ? `${payment.status} · ${payment.reference}` : 'Not started'}</p>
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
          <tr><td colSpan={3} className="py-2">{order.shippingLabel}</td><td className="text-right">{money(order.shippingTotal)}</td></tr>
          <tr className="font-medium"><td colSpan={3}>Total</td><td className="text-right">{money(order.total)}</td></tr>
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2">
        {next.map((to) => (
          <Button key={to} type="button" loading={busy} variant={to === 'cancelled' ? 'destructive' : 'default'}
            onClick={() => void send('status', { status: to })}>{`Mark as ${to}`}</Button>
        ))}
        {TRANSITIONS[order.status].includes('refunded') && (
          <Button type="button" variant="destructive" loading={busy} onClick={() => {
            if (window.confirm(`Refund ${money(order.total)}?`)) void send('refund', {});
          }}>Refund</Button>
        )}
      </div>
      <form className="flex gap-2" onSubmit={(event) => {
        event.preventDefault();
        void send('tracking', { tracking }).then((ok) => ok && toast.success('Saved'));
      }}>
        <Input aria-label="Tracking number" placeholder="Tracking number" value={tracking} onChange={(event) => setTracking(event.target.value)} />
        <Button type="submit" variant="outline">Save tracking number</Button>
      </form>
      <section aria-label="History" className="space-y-2 text-sm">
        <h2 className="font-medium">History</h2>
        <ul>
          {history.map((entry) => <li key={entry.id}>{`${when(entry.createdAt)} · ${entry.text}${entry.userName ? ` (${entry.userName})` : ''}`}</li>)}
        </ul>
        <form className="flex gap-2" onSubmit={(event) => {
          event.preventDefault();
          void send('notes', { text: note }).then((ok) => ok && setNote(''));
        }}>
          <Input aria-label="Note" placeholder="Note, only for you" value={note} onChange={(event) => setNote(event.target.value)} />
          <Button type="submit" variant="outline" disabled={!note.trim()}>Add note</Button>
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
      <PageHeader title="Orders" />
      <div className="flex flex-wrap gap-2">
        <select aria-label="Status" className="h-9 rounded-md border bg-background px-2 text-sm" value={status}
          onChange={(event) => { setStatus(event.target.value as OrderStatus | ''); setPage(1); }}>
          <option value="">All states</option>
          {STATUSES.map((one) => <option key={one} value={one}>{one}</option>)}
        </select>
        <Input aria-label="Search" placeholder="Number, name or email" value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      </div>
      {!list ? <ListSkeleton /> : list.orders.length === 0 ? <p className="text-sm text-muted-foreground">No orders found.</p> : (
        <table className="w-full text-left text-sm">
          <thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Status</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {list.orders.map((order) => (
              <tr key={order.id} className="border-b">
                <td className="py-2">
                  <button type="button" className="underline" onClick={() => setOpen(order.id)}>{`Order ${order.number}`}</button>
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
