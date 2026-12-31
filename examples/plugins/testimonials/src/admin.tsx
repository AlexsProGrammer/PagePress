// The admin part: the block in the builder, and a page to add and delete quotes

import { createElement, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  Button, DataTable, Input, PageHeader, defineAdminPlugin, toast,
} from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import { testimonialsBlock, type Quote } from './block.js';

function QuotesPage({ api }: { api: AdminPluginContext['api'] }) {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [name, setName] = useState('');
  const [quote, setQuote] = useState('');

  const reload = () => api.get<Quote[]>('/quotes').then(setQuotes, (error: Error) => toast.error(error.message));
  useEffect(() => { void reload(); }, []);

  const run = (action: Promise<unknown>) => action.then(reload, (error: Error) => toast.error(error.message));
  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(api.post('/quotes', { name, quote }).then(() => { setName(''); setQuote(''); }));
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Testimonials" description="Shown by the Testimonials block" />
      <form className="flex flex-wrap gap-2" onSubmit={add}>
        <Input aria-label="Name" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} required />
        <Input aria-label="Quote" placeholder="Quote" value={quote} onChange={(event) => setQuote(event.target.value)} required />
        <Button type="submit">Add</Button>
      </form>
      <DataTable
        rows={quotes ?? []}
        loading={quotes === null}
        empty="No quotes yet."
        rowKey={(row) => String(row.id)}
        columns={[
          { id: 'name', header: 'Name', cell: (row) => row.name },
          { id: 'quote', header: 'Quote', cell: (row) => row.quote },
          {
            id: 'delete', label: 'Actions',
            cell: (row) => <Button variant="ghost" onClick={() => void run(api.delete(`/quotes/${row.id}`))}>Delete</Button>,
          },
        ]}
      />
    </div>
  );
}

export default defineAdminPlugin({
  setup(pp) {
    pp.blocks.register(testimonialsBlock(createElement, z));
    pp.admin.addPage({ path: '', title: 'Testimonials', permission: 'manage', component: () => <QuotesPage api={pp.api} /> });
    pp.admin.addNavItem({ label: 'Testimonials', icon: 'quote', page: '', permission: 'manage' });
  },
});
