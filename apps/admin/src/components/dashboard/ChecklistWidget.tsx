// What a new site still needs. It can be hidden, which the browser remembers

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CircleCheck, Circle } from 'lucide-react';
import type { ChecklistItem, ChecklistItemId } from '@pagepress/types';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { WidgetCard } from './WidgetCard';

const HIDDEN_KEY = 'pagepress-checklist-hidden';
const TEMPLATES = '/templates?tab=page-templates';

const ENTRIES: Record<ChecklistItemId, { label: string; path: (targetId: string | null) => string }> = {
  logo: { label: 'Add your logo', path: () => '/settings?tab=branding' },
  favicon: { label: 'Add a favicon', path: () => '/settings?tab=branding' },
  homepage: { label: 'Edit your homepage', path: (id) => (id ? `/pages/${id}/edit` : '/pages') },
  header: { label: 'Publish a header template', path: () => TEMPLATES },
  footer: { label: 'Publish a footer template', path: () => TEMPLATES },
  imprint: { label: 'Publish an imprint page', path: (id) => (id ? `/pages/${id}/edit` : '/pages?new=1&title=Imprint') },
  privacy: { label: 'Publish a privacy page', path: (id) => (id ? `/pages/${id}/edit` : '/pages?new=1&title=Privacy') },
  indexing: { label: 'Allow search engines to index the site', path: () => '/settings?tab=seo' },
};

function Entry({ item }: { item: ChecklistItem }) {
  const { label, path } = ENTRIES[item.id];
  const Icon = item.done ? CircleCheck : Circle;
  return (
    <li>
      <Link to={path(item.targetId)} className="flex items-center gap-2 rounded-md p-2 text-sm hover:bg-muted">
        <Icon aria-hidden className="h-4 w-4 shrink-0" />
        <span className={item.done ? 'text-muted-foreground line-through' : ''}>{label}</span>
        <span className="sr-only">{item.done ? ': done' : ': open'}</span>
      </Link>
    </li>
  );
}

export function ChecklistWidget() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY) === '1');
  const query = useQuery({ queryKey: ['dashboard', 'checklist'], queryFn: api.dashboard.checklist, staleTime: 0 });
  const items = query.data?.items ?? [];
  const done = items.filter((item) => item.done).length;

  const hide = (value: boolean) => {
    if (value) localStorage.setItem(HIDDEN_KEY, '1');
    else localStorage.removeItem(HIDDEN_KEY);
    setHidden(value);
  };

  // Nothing left to do
  if (items.length > 0 && done === items.length) return null;
  if (hidden) {
    return <Button variant="link" className="px-0" onClick={() => hide(false)}>Show the setup checklist</Button>;
  }

  return (
    <WidgetCard
      title="Set up your site"
      query={query}
      action={<Button variant="ghost" size="sm" onClick={() => hide(true)}>Hide</Button>}
    >
      <p className="mb-2 text-sm text-muted-foreground">{done} of {items.length} done</p>
      <ul className="grid gap-1 sm:grid-cols-2">
        {items.map((item) => <Entry key={item.id} item={item} />)}
      </ul>
    </WidgetCard>
  );
}
