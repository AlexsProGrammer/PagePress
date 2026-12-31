// The plugins of the site, for super admins: cards, installing, updating, removing, and in
// developer mode the overview of all hooks

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { pluginsApi, type InstalledPlugin, type PluginDetails } from '@/api/plugins';
import { EmptyState } from '@/components/admin/EmptyState';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { HookList } from '@/components/plugins/HookList';
import { InstallDialog } from '@/components/plugins/InstallDialog';
import { PluginSummary } from '@/components/plugins/PluginSummary';
import { RemoveDialog } from '@/components/plugins/RemoveDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { errorMessage } from '@/lib/format';
import { LucideByName } from '@/lib/lucide-by-name';
import { reloadAfterRestart } from '@/plugins/restart';
import { usePluginStore } from '@/plugins/store';
import { t } from '@/i18n';

const DEVELOPER_KEY = 'pagepress-developer-mode';

type Open =
  | { type: 'install' }
  | { type: 'update' | 'activate' | 'deactivate' | 'remove' | 'details' | 'changelog'; plugin: InstalledPlugin };

const STATUS = {
  active: { label: t('Active'), variant: 'default' },
  inactive: { label: t('Inactive'), variant: 'secondary' },
  error: { label: t('Error'), variant: 'destructive' },
} as const;

export function PluginsPage() {
  const list = useQuery({ queryKey: ['plugins'], queryFn: pluginsApi.list });
  const adminErrors = usePluginStore((state) => state.errors);
  const settingsPages = usePluginStore((state) => state.settingsPages);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [developer, setDeveloper] = useState(() => localStorage.getItem(DEVELOPER_KEY) === 'true');
  useEffect(() => { localStorage.setItem(DEVELOPER_KEY, String(developer)); }, [developer]);

  /** Run a change that restarts the server, then load the admin again */
  const change = async (action: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    try {
      await action();
      setOpen(null);
      setRestarting(true);
      await reloadAfterRestart();
    } catch (error) {
      toast.error(errorMessage(error, fallback));
      setBusy(false);
      void list.refetch();
    }
  };

  const data = list.data;
  return (
    <div className="space-y-6">
      <PageHeader title={t('Plugins')} description={t('Add features to your site')}>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={developer} onCheckedChange={setDeveloper} aria-label={t('Developer mode')} />
          {t('Developer mode')}
        </label>
        {data && !data.locked && <Button onClick={() => setOpen({ type: 'install' })}>{t('Install plugin')}</Button>}
      </PageHeader>

      {restarting && <p role="status" className="rounded-md border p-3 text-sm">{t('The server is restarting. This page reloads by itself.')}</p>}
      {data?.safeMode && <p className="rounded-md border border-destructive p-3 text-sm">{t('Safe mode is on: no plugin is loaded.')}</p>}
      {data?.locked && <p className="rounded-md border p-3 text-sm">{t('Installing and updating is locked on this server (PLUGINS_LOCKED).')}</p>}

      {list.error && <ErrorState message={errorMessage(list.error, t('The plugins could not be loaded'))} onRetry={() => void list.refetch()} />}
      {list.isPending && <ListSkeleton />}
      {data && data.plugins.length === 0 && <EmptyState title={t('No plugins are installed.')} />}

      <ul className="grid gap-4 lg:grid-cols-2">
        {data?.plugins.map((plugin) => {
          const failure = plugin.error ?? adminErrors[plugin.id];
          const status = STATUS[plugin.status];
          return (
            <li key={plugin.id} className="min-w-0">
              <Card className="h-full" aria-label={plugin.name} role="group">
                <CardContent className="space-y-3 pt-6">
                  <div className="flex items-start gap-3">
                    <LucideByName name={plugin.icon ?? 'puzzle'} className="h-8 w-8 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <h2 className="font-semibold">{plugin.name} <span className="text-sm font-normal text-muted-foreground">{plugin.version}</span></h2>
                      <p className="text-sm text-muted-foreground">{plugin.description}</p>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                    <Switch
                      aria-label={t('Activate {{name}}', { name: plugin.name })}
                      checked={plugin.status === 'active'}
                      disabled={busy}
                      onCheckedChange={(on) => setOpen({ type: on ? 'activate' : 'deactivate', plugin })}
                    />
                  </div>

                  {plugin.restartPending && <p className="text-sm">{t('Waits for a restart.')}</p>}
                  {failure && (
                    <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
                      <p className="line-clamp-2 text-destructive">{failure}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => setOpen({ type: 'details', plugin })}>{t('Details')}</Button>
                        {plugin.status !== 'active' && (
                          <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => void change(() => pluginsApi.activate(plugin.id), t('The plugin could not be activated'))}>
                            {t('Try again')}
                          </Button>
                        )}
                        {plugin.status !== 'inactive' && (
                          <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => void change(() => pluginsApi.deactivate(plugin.id), t('The plugin could not be deactivated'))}>
                            {t('Deactivate')}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {plugin.loaded && (plugin.hasSettings || settingsPages.some((page) => page.pluginId === plugin.id)) && (
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/plugins/${plugin.id}/settings`}>{t('Settings')}</Link>
                      </Button>
                    )}
                    {!data.locked && <Button size="sm" variant="ghost" onClick={() => setOpen({ type: 'update', plugin })}>{t('Update')}</Button>}
                    {plugin.changelog && <Button size="sm" variant="ghost" onClick={() => setOpen({ type: 'changelog', plugin })}>{t('Changelog')}</Button>}
                    {plugin.status !== 'active' && <Button size="sm" variant="ghost" onClick={() => setOpen({ type: 'remove', plugin })}>{t('Remove')}</Button>}
                  </div>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>

      {developer && <HookList />}

      {data && (open?.type === 'install' || open?.type === 'update') && (
        <InstallDialog
          current={open.type === 'update' ? open.plugin : undefined}
          notice={data.notice}
          onClose={() => setOpen(null)}
          onDone={(id) => {
            setOpen(null);
            // An update of a running plugin restarts the server
            if (data.plugins.some((plugin) => plugin.id === id && plugin.status === 'active')) {
              setRestarting(true);
              void reloadAfterRestart();
            } else {
              void list.refetch();
            }
          }}
        />
      )}

      {data && open?.type === 'activate' && (
        <Question
          title={t('Activate "{{name}}"?', { name: open.plugin.name })}
          description={data.notice}
          confirm={t("Activate")}
          busy={busy}
          onClose={() => setOpen(null)}
          onConfirm={() => void change(() => pluginsApi.activate(open.plugin.id), t('The plugin could not be activated'))}
        >
          <PluginSummary plugin={open.plugin} />
        </Question>
      )}
      {open?.type === 'deactivate' && (
        <Question
          title={t('Deactivate "{{name}}"?', { name: open.plugin.name })}
          description={t('Its data is kept. The server restarts, which takes a few seconds.')}
          confirm={t("Deactivate")}
          busy={busy}
          onClose={() => setOpen(null)}
          onConfirm={() => void change(() => pluginsApi.deactivate(open.plugin.id), t('The plugin could not be deactivated'))}
        />
      )}
      {open?.type === 'remove' && (
        <RemoveDialog plugin={open.plugin} onClose={() => setOpen(null)} onRemoved={() => { setOpen(null); void list.refetch(); }} />
      )}
      {open?.type === 'details' && (
        <Info title={t('Error of "{{name}}"', { name: open.plugin.name })} onClose={() => setOpen(null)}
          text={open.plugin.error ?? adminErrors[open.plugin.id] ?? ''} />
      )}
      {open?.type === 'changelog' && (
        <Info title={t('Changelog of "{{name}}"', { name: open.plugin.name })} onClose={() => setOpen(null)} text={open.plugin.changelog ?? ''} />
      )}
    </div>
  );
}

function Question({ title, description, confirm, busy, onClose, onConfirm, children }: {
  title: string; description: string; confirm: string; busy: boolean; onClose: () => void; onConfirm: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('Cancel')}</Button>
          <Button loading={busy} onClick={onConfirm}>{confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Info({ title, text, onClose }: { title: string; text: PluginDetails['changelog'] & string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words text-sm">{text}</pre>
      </DialogContent>
    </Dialog>
  );
}
