// What an empty container shows in the builder, so that it can be seen and filled

import { useNode } from '@craftjs/core';
import { Plus } from 'lucide-react';
import { useBuilderStore } from '@/stores/builder';
import { t } from '@/i18n';

export function EmptyHint() {
  const isPreview = useBuilderStore((s) => s.isPreviewMode);
  const { id, empty } = useNode((node) => ({ id: node.id, empty: node.data.nodes.length === 0 }));
  const openQuickInsert = useBuilderStore((s) => s.openQuickInsert);

  // The page itself has its own start screen
  if (!empty || isPreview || id === 'ROOT') return null;

  return (
    <button
      type="button"
      data-pp-editor-only
      className="flex min-h-12 w-full flex-1 items-center justify-center gap-1 rounded border border-dashed border-gray-400 bg-transparent p-2 text-xs text-gray-600 hover:border-blue-500 hover:text-blue-700"
      onClick={() => openQuickInsert({ parentId: id, index: 0 })}
    >
      <Plus className="size-4" aria-hidden="true" />
      {t('Add an element')}
    </button>
  );
}
