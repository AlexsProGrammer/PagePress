// The Media panel: a click on a picture or video puts it on the page

import { useState } from 'react';
import { Element } from '@craftjs/core';
import { useQuery } from '@tanstack/react-query';
import { Image as ImageIcon } from 'lucide-react';
import { api, type MediaItem } from '@/api';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { BLOCKS } from '../../blocks/catalog';
import { useInsertBlock } from '../../blocks/insert';
import { componentResolver } from '../../resolver';
import { t } from '@/i18n';

export function MediaPanel() {
  const [search, setSearch] = useState('');
  const insert = useInsertBlock();
  const { data, error, refetch, isPending } = useQuery({
    queryKey: ['media', 'builder-panel', search],
    queryFn: () => api.media.list({ search, limit: 40, sort: 'newest' }),
  });
  const files = (data?.media ?? []).filter((item) => item.kind === 'image' || item.kind === 'video');

  const add = (item: MediaItem) => {
    const block = BLOCKS.find((b) => b.id === item.kind)!;
    const element = item.kind === 'image'
      ? <Element is={componentResolver.Image} src={item.url} alt={item.altText ?? ''} />
      : <Element is={componentResolver.Video} source="upload" url={item.url} />;
    insert({ ...block, element });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b p-3">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search media...')} aria-label={t('Search media')} className="h-8 text-sm" />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">
          {error && (
            <div role="alert" className="space-y-2 text-center text-sm">
              <p className="text-destructive">{error.message}</p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>{t('Try again')}</Button>
            </div>
          )}
          {!error && !isPending && files.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t('No pictures or videos. Upload them under Media in the admin.')}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {files.map((item) => {
              const name = item.title || item.originalName;
              return (
                <button key={item.id} type="button" onClick={() => add(item)} aria-label={t('Add {{name}}', { name: name })} title={name}
                  className="flex aspect-square items-center justify-center overflow-hidden rounded border bg-muted hover:border-primary">
                  {item.kind === 'image'
                    ? <img src={item.url} alt="" loading="lazy" className="size-full object-cover" />
                    : <span className="flex flex-col items-center gap-1 px-1 text-xs"><ImageIcon className="size-5" aria-hidden="true" />{name}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
