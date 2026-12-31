// The Add panel: a click adds a block, dragging places it. Favourites and recently used come first

import { useState } from 'react';
import { useEditor } from '@craftjs/core';
import { Search, Star } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useCan } from '@/hooks/useCan';
import { useBuilderLayoutStore } from '@/stores/builderLayout';
import { cn } from '@/lib/utils';
import { CATEGORIES, SECTION_LAYOUTS, findBlocks, type BlockDef } from '../../blocks/catalog';
import { useInsertBlock } from '../../blocks/insert';
import { t } from '@/i18n';

function BlockItem({ block }: { block: BlockDef }) {
  const { connectors } = useEditor();
  const insert = useInsertBlock();
  const favourite = useBuilderLayoutStore((s) => s.favourites.includes(block.id));
  const toggleFavourite = useBuilderLayoutStore((s) => s.toggleFavourite);

  return (
    <div className="group relative">
      <button
        type="button"
        ref={(ref) => { if (ref) connectors.create(ref, block.element); }}
        onClick={() => insert(block)}
        title={block.description}
        className="flex w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border bg-card p-3 text-xs font-medium hover:border-primary/50 hover:bg-accent"
      >
        <block.icon className="size-5 text-muted-foreground" aria-hidden="true" />
        <span className="text-center">{block.label}</span>
      </button>
      <button
        type="button"
        onClick={() => toggleFavourite(block.id)}
        aria-pressed={favourite}
        aria-label={t('Favourite {{label}}', { label: block.label })}
        className={cn('absolute right-1 top-1 rounded p-0.5 focus-visible:opacity-100 group-hover:opacity-100', favourite ? 'opacity-100' : 'opacity-0')}
      >
        <Star className={cn('size-3.5', favourite ? 'fill-amber-500 text-amber-600' : 'text-muted-foreground')} aria-hidden="true" />
      </button>
    </div>
  );
}

function Group({ title, blocks }: { title: string; blocks: BlockDef[] }) {
  if (blocks.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="grid grid-cols-2 gap-2">
        {blocks.map((block) => <BlockItem key={block.id} block={block} />)}
      </div>
    </section>
  );
}

export function AddPanel() {
  const [search, setSearch] = useState('');
  const canWriteCode = useCan('code.write');
  const favourites = useBuilderLayoutStore((s) => s.favourites);
  const recent = useBuilderLayoutStore((s) => s.recent);
  const found = findBlocks(search, canWriteCode);
  const pick = (ids: string[]) => ids.flatMap((id) => found.filter((b) => b.id === id));
  const isLayout = (block: BlockDef) => SECTION_LAYOUTS.includes(block);

  return (
    <div className="flex h-full min-h-0 flex-col" onDragOver={(e) => e.preventDefault()}>
      <div className="relative border-b p-3">
        <Search className="absolute left-5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search blocks...')} aria-label={t('Search blocks to add')} className="h-8 pl-8 text-sm" />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-2 p-3">
          {!search && <Group title={t('Favourites')} blocks={pick(favourites)} />}
          {!search && <Group title={t('Recently used')} blocks={pick(recent)} />}
          <Group title={t('Section layouts')} blocks={found.filter(isLayout)} />
          {CATEGORIES.map((category) => (
            <Group key={category.id} title={category.label} blocks={found.filter((b) => b.category === category.id && !isLayout(b))} />
          ))}
          {found.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{t('No blocks match your search')}</p>}
        </div>
      </ScrollArea>
      <p className="border-t p-3 text-center text-xs text-muted-foreground">{t('Click or drag. Press / to search.')}</p>
    </div>
  );
}
