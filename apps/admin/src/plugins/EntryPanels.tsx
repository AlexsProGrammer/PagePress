// The cards that plugins add below the form of an entry

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuthStore } from '@/stores/auth';
import { PluginBoundary } from './PluginBoundary';
import { mayUse, usePluginStore } from './store';

export function EntryPanels({ type, entryId }: { type: string; entryId: string }) {
  const permissions = useAuthStore((state) => state.user?.permissions);
  const panels = usePluginStore((state) => state.entryPanels);
  return (
    <>
      {panels.filter((panel) => panel.type === type).filter(mayUse(permissions)).map(({ component: Panel, ...panel }) => (
        <Card key={`${panel.pluginId}/${panel.id}`} role="region" aria-label={panel.title}>
          <CardHeader><CardTitle>{panel.title}</CardTitle></CardHeader>
          <CardContent>
            <PluginBoundary pluginId={panel.pluginId} pluginName={panel.pluginName}><Panel entryId={entryId} /></PluginBoundary>
          </CardContent>
        </Card>
      ))}
    </>
  );
}
