// The older versions of a script, compared with the code in the editor

import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ScriptInput } from '@pagepress/types';
import { scriptsApi } from '@/api/scripts';
import { ErrorState } from '@/components/admin/ErrorState';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { errorMessage } from '@/lib/format';
import { LANGUAGES } from './labels';
import { t, dateLocale } from '@/i18n';

const DiffEditor = lazy(() =>
  import('@/lib/monaco')
    .then(() => import('@monaco-editor/react'))
    .then((mod) => ({ default: mod.DiffEditor })),
);

interface Props {
  id: string;
  current: ScriptInput;
  onClose: () => void;
  /** Put an older version into the editor. It is stored only when saved */
  onUse: (data: ScriptInput) => void;
}

export function HistoryDialog({ id, current, onClose, onUse }: Props) {
  const history = useQuery({ queryKey: ['scripts', id, 'revisions'], queryFn: () => scriptsApi.revisions(id), staleTime: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const revisions = history.data?.revisions ?? [];
  const revision = revisions.find((r) => r.id === selected) ?? revisions[1] ?? revisions[0];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t('History')}</DialogTitle>
          <DialogDescription>{t('Left the older version, right the code in the editor.')}</DialogDescription>
        </DialogHeader>
        {history.error && <ErrorState message={errorMessage(history.error, t('The history could not be loaded'))} onRetry={() => void history.refetch()} />}
        <div className="flex gap-3">
          <ul aria-label={t('Versions')} className="max-h-[50vh] w-48 shrink-0 space-y-1 overflow-y-auto text-sm">
            {revisions.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={revision?.id === item.id}
                  className="w-full rounded border px-2 py-1 text-left aria-pressed:bg-muted"
                  onClick={() => setSelected(item.id)}
                >
                  {new Date(item.createdAt).toLocaleString(dateLocale)}
                  <span className="block text-muted-foreground">{item.author ?? t('System')}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="h-[50vh] min-w-0 flex-1 border">
            {revision && (
              <Suspense fallback={<p className="p-3 text-sm">{t('Loading…')}</p>}>
                <DiffEditor
                  height="100%"
                  theme="vs-dark"
                  language={LANGUAGES[current.type]}
                  original={revision.data.code}
                  modified={current.code}
                  options={{ readOnly: true, minimap: { enabled: false }, automaticLayout: true }}
                />
              </Suspense>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('Close')}</Button>
          <Button disabled={!revision} onClick={() => { if (revision) { onUse(revision.data); onClose(); } }}>{t('Use this version')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
