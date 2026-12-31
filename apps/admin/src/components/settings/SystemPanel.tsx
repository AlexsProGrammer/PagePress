// PagePress v0.0.37 - 2026-12-30
// The System tab of the settings: backups, and the resets. Super admins only

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Download, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, type ResetScope } from '@/api';
import { errorMessage } from '@/lib/format';
import { ErrorState } from '@/components/admin/ErrorState';
import { formatFileSize } from '@/components/media/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';

const RESETS: Array<{ scope: ResetScope; label: string; hint: string }> = [
  { scope: 'pages', label: 'Reset pages', hint: 'Pages, posts and redirects' },
  { scope: 'media', label: 'Reset media', hint: 'Files, folders and versions' },
  { scope: 'content', label: 'Reset content', hint: 'Everything except users and roles' },
  { scope: 'factory', label: 'Factory reset', hint: 'Everything, and all other users' },
];

export function SystemPanel() {
  const client = useQueryClient();
  const [resetScope, setResetScope] = useState<ResetScope | null>(null);
  const query = useQuery({ queryKey: ['backups'], queryFn: () => api.backups.list() });
  const backups = query.data?.backups ?? null;
  const folder = query.data?.folder ?? 'backups';
  const refresh = () => client.invalidateQueries({ queryKey: ['backups'] });

  const create = useMutation({
    mutationFn: () => api.backups.create(),
    onSuccess: ({ backup }) => { toast.success(`Backup made: ${backup.name}`); void refresh(); },
    onError: (error) => toast.error(errorMessage(error, 'The backup failed')),
  });
  const remove = useMutation({
    mutationFn: (name: string) => api.backups.remove(name),
    onSuccess: () => { toast.success('Backup deleted'); void refresh(); },
    onError: (error) => toast.error(errorMessage(error, 'Could not delete the backup')),
  });
  const deleteBackup = (name: string) => {
    if (window.confirm(`Delete the backup ${name}? It cannot be restored afterwards.`)) remove.mutate(name);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2"><Archive className="h-5 w-5" /> Backups</CardTitle>
              <CardDescription>
                A backup holds the database, the uploads, the fonts, and the password hashes of every user.
                Keep it private. Files are kept in the <code className="font-mono">{folder}</code> folder of the data folder,
                which the web server does not serve. Restore with <code className="font-mono">pnpm restore &lt;file&gt;</code> while the server is stopped.
              </CardDescription>
            </div>
            <Button onClick={() => create.mutate()} loading={create.isPending}>
              {create.isPending ? 'Making backup...' : 'Make backup now'}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {query.error && <ErrorState message={errorMessage(query.error, 'Could not load the backups')} onRetry={() => void query.refetch()} />}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>File</TableHead>
                <TableHead>Made</TableHead>
                <TableHead>Size</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {backups === null ? (
                <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Loading...</TableCell></TableRow>
              ) : backups.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">No backups yet. Every reset makes one first.</TableCell></TableRow>
              ) : backups.map((backup) => (
                <TableRow key={backup.name}>
                  <TableCell className="font-mono text-xs">{backup.name}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{new Date(backup.createdAt).toLocaleString()}</TableCell>
                  <TableCell className="text-sm">{formatFileSize(backup.size)}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <a href={api.backups.downloadUrl(backup.name)} download={backup.name}>
                          <Download className="mr-1 h-4 w-4" /> Download
                        </a>
                      </Button>
                      <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => deleteBackup(backup.name)} aria-label={`Delete ${backup.name}`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="border-destructive">
        <CardHeader>
          <CardTitle>Reset</CardTitle>
          <CardDescription>
            Each reset makes a backup first. If the backup fails, nothing is reset. The dialog shows what will be deleted.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {RESETS.map((reset) => (
            <Button
              key={reset.scope}
              variant="outline"
              className="h-auto flex-col items-start gap-1 border-destructive/40 p-4 text-left"
              onClick={() => setResetScope(reset.scope)}
            >
              <span className="flex items-center gap-2 font-semibold text-destructive"><RotateCcw className="h-4 w-4" /> {reset.label}</span>
              <span className="whitespace-normal text-xs font-normal text-muted-foreground">{reset.hint}</span>
            </Button>
          ))}
        </CardContent>
      </Card>

      {resetScope && (
        <ResetDialog
          scope={resetScope}
          onClose={() => setResetScope(null)}
          onDone={refresh}
        />
      )}
    </div>
  );
}

interface ResetDialogProps {
  scope: ResetScope;
  onClose: () => void;
  onDone: () => Promise<void>;
}

function ResetDialog({ scope, onClose, onDone }: ResetDialogProps) {
  const [typed, setTyped] = useState('');
  const previewQuery = useQuery({ queryKey: ['reset-preview', scope], queryFn: () => api.settings.reset.preview(scope), gcTime: 0 });
  const preview = previewQuery.data ?? null;
  const matches = preview !== null && typed.trim() === preview.siteTitle.trim();

  const reset = useMutation({
    mutationFn: () => api.settings.reset.run(scope, typed),
    onSuccess: async (result) => {
      toast.success(`${result.message}. Backup saved as ${result.backup.path}`);
      await onDone();
      onClose();
    },
  });
  const running = reset.isPending;
  const error = previewQuery.error
    ? errorMessage(previewQuery.error, 'Could not load what the reset deletes')
    : reset.error && errorMessage(reset.error, 'The reset failed. Nothing was deleted.');

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !running) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{preview?.title ?? 'Reset'}</DialogTitle>
          <DialogDescription>{preview?.description ?? 'Loading...'}</DialogDescription>
        </DialogHeader>

        {preview && (
          <div className="space-y-4 text-sm">
            <div>
              <p className="mb-1 font-medium">This will delete</p>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
                {preview.items.map((item) => (
                  <li key={item.label} className="flex justify-between">
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="font-mono">{item.count}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 font-medium">This is kept</p>
              <p className="text-muted-foreground">{preview.keeps.join(', ')}</p>
            </div>
            <p className="rounded-md bg-muted p-3 text-muted-foreground">
              A backup is made first and saved in the <code className="font-mono">{preview.backupFolder}</code> folder.
            </p>
            <div className="space-y-2">
              <label htmlFor="reset-confirm" className="block">
                Type the site name <span className="font-semibold">{preview.siteTitle}</span> to confirm
              </label>
              <Input
                id="reset-confirm"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                autoComplete="off"
                disabled={running}
              />
            </div>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={running}>Cancel</Button>
          <Button variant="destructive" onClick={() => reset.mutate()} disabled={!matches} loading={running}>
            {running ? 'Making backup and resetting...' : 'Yes, reset now'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
