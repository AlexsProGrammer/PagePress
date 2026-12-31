// Install or update from a ZIP file or an npm package: first look into it, then decide

import { useState } from 'react';
import { toast } from 'sonner';
import { pluginsApi, type InspectedPlugin, type InstalledPlugin, type PluginSource } from '@/api/plugins';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessage } from '@/lib/format';
import { PluginSummary } from './PluginSummary';

export function InstallDialog({ current, notice, onClose, onDone }: {
  /** Set for an update */
  current?: InstalledPlugin;
  notice: string;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [found, setFound] = useState<{ plugin: InspectedPlugin; source: PluginSource } | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(errorMessage(error, 'That did not work'));
    } finally {
      setBusy(false);
    }
  };

  const look = () => run(async () => {
    const source: PluginSource = file ? { type: 'zip', file } : { type: 'npm', name: name.trim() };
    const { plugin } = await pluginsApi.inspect(source);
    if (current && plugin.id !== current.id) throw new Error(`This is the plugin "${plugin.id}", not "${current.id}"`);
    // The version that was looked at is the one that is installed
    setFound({ plugin, source: source.type === 'npm' ? { ...source, version: plugin.version } : source });
  });

  const install = () => run(async () => {
    const { source, plugin } = found!;
    await (current ? pluginsApi.update(current.id, source) : pluginsApi.install(source));
    toast.success(current ? `Updated to ${plugin.version}` : `Installed "${plugin.name}". Switch it on to use it`);
    onDone(plugin.id);
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{current ? `Update "${current.name}"` : 'Install plugin'}</DialogTitle>
          <DialogDescription>
            {current ? `Installed is ${current.version}. A backup is made before the update.` : 'From a ZIP file or an npm package.'}
          </DialogDescription>
        </DialogHeader>

        {found ? (
          <div className="space-y-3">
            <p className="font-medium">
              {found.plugin.name} {found.plugin.version}
              {!current && found.plugin.installedVersion && ` (data of ${found.plugin.installedVersion} is kept)`}
            </p>
            <p className="text-sm text-muted-foreground">{found.plugin.description}</p>
            <PluginSummary plugin={found.plugin} />
            {current && found.plugin.changelog && (
              <section aria-label="Changelog">
                <h3 className="text-sm font-medium">Changelog</h3>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">{found.plugin.changelog}</pre>
              </section>
            )}
            <p className="rounded-md border border-destructive p-3 text-sm">{notice}</p>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
              I trust this plugin and its author
            </label>
          </div>
        ) : (
          <form id="plugin-source" className="space-y-3" onSubmit={(event) => { event.preventDefault(); void look(); }}>
            <div className="space-y-1">
              <Label htmlFor="plugin-file">ZIP file</Label>
              <Input id="plugin-file" type="file" accept=".zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="plugin-npm">or npm package</Label>
              <Input id="plugin-npm" value={name} onChange={(event) => setName(event.target.value)} disabled={file !== null} maxLength={214} />
            </div>
          </form>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {found
            ? <Button loading={busy} disabled={!accepted} onClick={() => void install()}>{current ? 'Update' : 'Install'}</Button>
            : <Button type="submit" form="plugin-source" loading={busy} disabled={!file && !name.trim()}>Continue</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
