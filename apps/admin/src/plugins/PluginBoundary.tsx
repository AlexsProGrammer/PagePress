// Every place where a plugin shows something is wrapped in this, so that a plugin that throws
// never takes the admin with it

import { useState, type ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { CircleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { pluginsApi } from '@/api/plugins';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/stores/auth';
import { errorMessage } from '@/lib/format';
import { reloadAfterRestart } from './restart';
import type { Owner } from './store';
import { t } from '@/i18n';

function Fallback({ pluginId, pluginName, error, retry }: Owner & { error: unknown; retry: () => void }) {
  const isSuperAdmin = useAuthStore((state) => state.user?.role === 'super_admin');
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);

  const deactivate = async () => {
    setBusy(true);
    try {
      await pluginsApi.deactivate(pluginId);
      await reloadAfterRestart();
    } catch (cause) {
      toast.error(errorMessage(cause, t('The plugin could not be deactivated')));
      setBusy(false);
    }
  };

  return (
    <div role="alert" className="min-w-0 space-y-2 rounded-lg border border-destructive p-3 text-sm">
      <p className="flex items-center gap-2 text-destructive">
        <CircleAlert aria-hidden className="h-4 w-4 shrink-0" />
        {t('The plugin "{{pluginName}}" failed here.', { pluginName })}
      </p>
      {details && (
        <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-xs">
          {error instanceof Error ? error.stack ?? error.message : String(error)}
        </pre>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" aria-expanded={details} onClick={() => setDetails(!details)}>{t('Details')}</Button>
        <Button type="button" size="sm" variant="outline" onClick={retry}>{t('Try again')}</Button>
        {isSuperAdmin && <Button type="button" size="sm" variant="destructive" loading={busy} onClick={() => void deactivate()}>{t('Deactivate')}</Button>}
      </div>
    </div>
  );
}

export function PluginBoundary({ pluginId, pluginName, children }: Owner & { children: ReactNode }) {
  return (
    <ErrorBoundary
      fallbackRender={({ error, resetErrorBoundary }) => (
        <Fallback pluginId={pluginId} pluginName={pluginName} error={error} retry={resetErrorBoundary} />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
