// Translations in the admin: the dialog that lists the languages of a thing, the button that opens
// it, and the label of the language of a row. Nothing shows on a site with one language

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { TranslatableKind } from '@pagepress/types';
import { api } from '@/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLanguages } from '@/hooks/useLanguages';
import { adminLanguage, t } from '@/i18n';

/** The name of a language in the language of the admin */
function nameOf(tag: string, fallback: string): string {
  try {
    return new Intl.DisplayNames([adminLanguage], { type: 'language' }).of(tag) ?? fallback;
  } catch {
    return fallback;
  }
}

export function LanguageBadge({ locale }: { locale?: string }) {
  const { languages, multilingual } = useLanguages();
  if (!multilingual) return null;
  const tag = languages.find((one) => one.locale === (locale ?? ''))?.tag ?? locale;
  return <Badge variant="outline" className="ml-2 uppercase">{tag}</Badge>;
}

export interface TranslationsProps {
  kind: TranslatableKind;
  id: string;
  title: string;
  /** Open the thing of another language. Without it there is nothing to open */
  onOpen?: (id: string) => void;
  onClose: () => void;
}

export function TranslationsDialog({ kind, id, title, onOpen, onClose }: TranslationsProps) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['translations', kind, id], queryFn: async () => (await api.translations.list(kind, id)).translations });
  const done = () => client.invalidateQueries();
  const failed = (error: Error) => toast.error(error.message);
  const create = useMutation({
    mutationFn: (locale: string) => api.translations.create(kind, id, locale),
    onSuccess: () => { toast.success(t('Translation created as a draft')); return done(); },
    onError: failed,
  });
  const checked = useMutation({ mutationFn: (other: string) => api.translations.markUpToDate(kind, other), onSuccess: done, onError: failed });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Translations of "{{title}}"', { title })}</DialogTitle>
          <DialogDescription>{t('A translation is a copy that keeps the design. Change its texts and publish it.')}</DialogDescription>
        </DialogHeader>
        {query.error && <p role="alert" className="text-sm text-destructive">{query.error.message}</p>}
        <ul className="space-y-2">
          {query.data?.map((one) => {
            const name = nameOf(one.tag, one.name);
            return (
              <li key={one.locale} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
                <span className="font-medium">{name}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{one.id ? one.title : t('Not translated yet')}</span>
                {one.id && !one.published && <Badge variant="secondary">{t('Draft')}</Badge>}
                {one.outdated && (
                  <>
                    <Badge variant="outline">{t('The original has changed')}</Badge>
                    <Button size="sm" variant="ghost" onClick={() => checked.mutate(one.id!)}>{t('Mark as up to date')}</Button>
                  </>
                )}
                {!one.id && (
                  <Button size="sm" loading={create.isPending && create.variables === one.locale} disabled={create.isPending}
                    aria-label={t('Translate into {{name}}', { name })} onClick={() => create.mutate(one.locale)}>{t('Translate')}</Button>
                )}
                {one.id && one.id !== id && onOpen && (
                  <Button size="sm" variant="outline" aria-label={t('Open {{label}}', { label: name })} onClick={() => { onClose(); onOpen(one.id!); }}>{t('Open')}</Button>
                )}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** A button that opens the dialog, hidden on a site with one language */
export function TranslationsButton({ kind, id, title, onOpen, ...button }: Omit<TranslationsProps, 'onClose'> & { size?: 'sm'; variant?: 'outline' | 'ghost' }) {
  const [open, setOpen] = useState(false);
  const { multilingual } = useLanguages();
  if (!multilingual) return null;
  return (
    <>
      <Button type="button" variant="outline" {...button} onClick={() => setOpen(true)}>{t('Translations')}</Button>
      {open && <TranslationsDialog kind={kind} id={id} title={title} onOpen={onOpen} onClose={() => setOpen(false)} />}
    </>
  );
}
