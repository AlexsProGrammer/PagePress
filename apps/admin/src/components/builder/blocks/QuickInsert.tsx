// The small search that adds a block: opened by "/", a "+" on the canvas or an empty container

import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useCan } from '@/hooks/useCan';
import { useBuilderStore } from '@/stores/builder';
import { cn } from '@/lib/utils';
import { findBlocks } from './catalog';
import { useInsertBlock } from './insert';
import { t } from '@/i18n';

export function QuickInsert() {
  const target = useBuilderStore((s) => s.quickInsert);
  const close = useBuilderStore((s) => s.closeQuickInsert);

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      {/* The new block is selected and shown, so the focus must not go back to where it was */}
      <DialogContent className="top-[20%] max-w-md translate-y-0 gap-3" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('Add a block')}</DialogTitle>
          <DialogDescription>{t('Type to search, then press Enter.')}</DialogDescription>
        </DialogHeader>
        {target !== null && <QuickInsertList />}
      </DialogContent>
    </Dialog>
  );
}

function QuickInsertList() {
  const target = useBuilderStore((s) => s.quickInsert);
  const canWriteCode = useCan('code.write');
  const insert = useInsertBlock();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const blocks = findBlocks(search, canWriteCode);
  const where = target === 'selection' || target === null ? undefined : target;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (current + step + blocks.length) % Math.max(1, blocks.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const block = blocks[active];
      if (block) insert(block, where);
    }
  };

  return (
    <>
      <Input
        autoFocus
        role="combobox"
        aria-label={t('Search blocks')}
        aria-expanded="true"
        aria-controls="quick-insert-list"
        aria-activedescendant={blocks[active] ? `quick-${blocks[active].id}` : undefined}
        value={search}
        onChange={(e) => { setSearch(e.target.value); setActive(0); }}
        onKeyDown={onKeyDown}
      />
      <ul id="quick-insert-list" role="listbox" aria-label={t('Blocks')} className="max-h-72 overflow-y-auto">
        {blocks.map((block, index) => (
          <li
            key={block.id}
            id={`quick-${block.id}`}
            role="option"
            aria-selected={index === active}
            ref={index === active ? (el) => el?.scrollIntoView?.({ block: 'nearest' }) : undefined}
            className={cn('flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm', index === active && 'bg-accent')}
            onMouseMove={() => setActive(index)}
            onClick={() => insert(block, where)}
          >
            <block.icon className="size-4 text-muted-foreground" aria-hidden="true" />
            {block.label}
          </li>
        ))}
        {blocks.length === 0 && <li className="px-2 py-3 text-sm text-muted-foreground">{t('No blocks match')}</li>}
      </ul>
    </>
  );
}
