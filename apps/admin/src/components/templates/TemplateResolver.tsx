// Which template wins for a page, entry or list, and why

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { useContentTypes } from '@/api/entries';
import { errorMessage } from '@/lib/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const KIND_LABELS = {
  header: 'Header', footer: 'Footer', single: 'Single entry',
  archive: 'Archive', category: 'Category', search: 'Search results',
} as const;

const SELECT = 'h-9 rounded-md border bg-background px-2 text-sm';

export function TemplateResolver() {
  const types = useContentTypes();
  // `page:<id>`, `entry:<id>`, `archive:<type>` or `search`
  const [target, setTarget] = useState('');
  const targets = useQuery({
    queryKey: ['templates', 'targets', 'resolver', types.data?.map((type) => type.slug)],
    queryFn: async () => [
      ...(await api.pages.list({ limit: 100 })).pages.map((page) => ({ id: `id:${page.id}`, title: `Page: ${page.title}` })),
      ...(await Promise.all((types.data ?? []).map(async (type) => [
        { id: `archive:${type.slug}`, title: `Archive: ${type.name}` },
        ...(await api.entries.list({ type: type.slug, limit: 50 })).entries
          .map((entry) => ({ id: `id:${entry.id}`, title: `${type.name}: ${entry.title}` })),
      ]))).flat(),
      { id: 'search:', title: 'Search results' },
    ],
    enabled: !!types.data,
  });

  const [kind, key] = target.split(':');
  const choices = useQuery({
    queryKey: ['templates', 'resolve', target],
    queryFn: async () => (await api.templates.resolve(
      kind === 'id' ? { id: key } : kind === 'archive' ? { list: 'archive', type: key } : { list: 'search' },
    )).choices,
    enabled: !!target,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Which template wins?</CardTitle>
        <CardDescription>Choose a page, entry or list to see the templates used for it.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <select aria-label="Show templates for" className={SELECT} value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="">Choose…</option>
          {targets.data?.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
        </select>
        {choices.error && <p className="text-sm text-destructive">{errorMessage(choices.error, 'Failed to resolve')}</p>}
        {choices.data && (
          <ul className="space-y-2 text-sm">
            {Object.entries(choices.data).map(([name, choice]) => (
              <li key={name}>
                <span className="font-medium">{KIND_LABELS[name as keyof typeof KIND_LABELS]}: </span>
                {choice.winner ? `${choice.winner.title} (${choice.winner.reason})` : 'No template, the standard view is used'}
                {choice.matches.length > (choice.winner ? 1 : 0) && (
                  <ul className="ml-4 list-disc text-muted-foreground">
                    {choice.matches.filter((match) => match.id !== choice.winner?.id).map((match) => (
                      <li key={match.id}>
                        {match.title}: {match.specificity ? `${match.reason}, but less specific or older` : match.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
