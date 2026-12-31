// PagePress v0.0.32 - 2026-12-30
// A reference to a global element. The canvas shows its published content, read only

import { useEditor, useNode } from '@craftjs/core';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { elementDomId } from '@pagepress/types';
import { api } from '@/api';
import { useCan } from '@/hooks/useCan';
import { useBuilderStore } from '@/stores/builder';
import { GlobalElementSettings } from './GlobalElement.settings';
import { t } from '@/i18n';

interface GlobalElementProps {
  globalElementId?: string;
}

/** `prefix` goes in front of the HTML IDs, as on the public page */
export function useRenderedElement(elementId: string, prefix: string) {
  return useQuery({
    queryKey: ['global-element', elementId, prefix],
    queryFn: () => api.globalElements.render(elementId, prefix),
    enabled: !!elementId,
    // It may just have been edited
    refetchOnMount: 'always',
    retry: false,
  });
}

export const GlobalElement = ({ globalElementId = '' }: GlobalElementProps) => {
  const { connectors: { connect, drag }, id, props } = useNode((node) => ({ id: node.id, props: node.data.props }));
  const { isSelected } = useEditor((state) => ({ isSelected: state.events.selected.has(id) }));
  const isPreviewMode = useBuilderStore((state) => state.isPreviewMode);
  const canEdit = useCan('templates.read', 'templates.update');
  const navigate = useNavigate();
  const { data, error, refetch } = useRenderedElement(globalElementId, elementDomId(id, props));

  return (
    <div
      ref={(ref) => { if (ref) connect(drag(ref)); }}
      className="relative"
      style={isPreviewMode ? undefined : {
        outline: isSelected ? '2px solid #9333ea' : '1px dashed #9333ea',
        outlineOffset: '-1px',
      }}
      onDoubleClick={() => {
        if (canEdit && !isPreviewMode && data) navigate(`/global-elements/${globalElementId}/edit`);
      }}
    >
      {!isPreviewMode && (
        <span className="absolute -top-4 right-0 z-10 whitespace-nowrap rounded-t-md bg-purple-600 px-1.5 text-[10px] font-medium text-white">
          🌐 {data?.name ?? t('Global element')}{data?.hasDraft && t(' · unpublished changes')}
        </span>
      )}
      {data ? (
        <>
          <style>{data.css}</style>
          {/* The server renders this without scripts. Clicks select the reference */}
          <div style={{ pointerEvents: 'none' }} dangerouslySetInnerHTML={{ __html: data.html }} />
        </>
      ) : (
        <p className="p-3 text-sm text-muted-foreground">
          {error ? (
            <>
              {t('This global element cannot be shown: {{message}}', { message: error.message })}{' '}
              <button type="button" className="underline" onClick={() => void refetch()}>{t('Try again')}</button>
            </>
          ) : t('Loading global element...')}
        </p>
      )}
    </div>
  );
};

GlobalElement.craft = {
  displayName: 'Global Element',
  props: { globalElementId: '' },
  rules: {
    canDrag: () => true,
    canMoveIn: () => false,
  },
  related: {
    settings: GlobalElementSettings,
  },
};
