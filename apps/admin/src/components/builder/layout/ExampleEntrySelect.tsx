// The entry a template is shown with while it is designed

import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { useContentTypes } from '@/api/entries';
import { useDynamicDataStore } from '../dynamic/dynamicDataStore';
import { t } from '@/i18n';

export function ExampleEntrySelect() {
  const types = useContentTypes();
  const exampleId = useDynamicDataStore((s) => s.exampleId);
  const setExample = useDynamicDataStore((s) => s.setExample);
  const entries = useQuery({
    queryKey: ['query', 'examples', types.data?.map((type) => type.slug)],
    queryFn: async () => Promise.all((types.data ?? []).map(async (type) => ({
      type,
      entries: (await api.entries.list({ type: type.slug, limit: 20, published: true })).entries,
    }))),
    enabled: !!types.data,
  });

  return (
    <select
      aria-label={t('Example entry')}
      className="h-8 max-w-48 rounded-md border bg-background px-2 text-sm"
      value={exampleId ?? ''}
      onChange={(event) => void setExample(event.target.value || null)}
    >
      <option value="">{t('No example entry')}</option>
      {entries.data?.filter((group) => group.entries.length).map((group) => (
        <optgroup key={group.type.slug} label={group.type.name}>
          {group.entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
