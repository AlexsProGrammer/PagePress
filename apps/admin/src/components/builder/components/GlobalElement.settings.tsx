// PagePress v0.0.32 - 2026-12-30
// Inspector of a reference to a global element

import { useNode } from '@craftjs/core';
import { useNavigate } from 'react-router-dom';
import { Pencil, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/useCan';
import { useGlobalElementActions } from '../globals/globalElementActions';
import { t } from '@/i18n';

export function GlobalElementSettings() {
  const { id, elementId } = useNode((node) => ({
    id: node.id,
    elementId: node.data.props.globalElementId as string,
  }));
  const { detach } = useGlobalElementActions();
  const canEdit = useCan('templates.read', 'templates.update');
  const canRead = useCan('templates.read');
  const navigate = useNavigate();

  return (
    <div className="space-y-3 p-4">
      <p className="text-sm text-muted-foreground">
        {t('This is a global element. Its content is stored once and is the same everywhere.')}
      </p>
      {canEdit && (
        <Button size="sm" className="w-full" onClick={() => navigate(`/global-elements/${elementId}/edit`)}>
          <Pencil className="mr-1.5 h-3.5 w-3.5" />
          {t('Edit global element')}
        </Button>
      )}
      {canRead && (
        <Button size="sm" variant="outline" className="w-full" onClick={() => void detach(id)}>
          <Unlink className="mr-1.5 h-3.5 w-3.5" />
          {t('Detach from this page')}
        </Button>
      )}
    </div>
  );
}
