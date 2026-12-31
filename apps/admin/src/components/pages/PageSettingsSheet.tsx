// PagePress v0.0.43 - 2026-12-31
// Settings of a page in a panel at the side: title, address, parent, status, templates and SEO

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, type Page } from '@/api';
import { pageKeys, usePageList } from '@/api/pages';
import type { StoredSeo } from '@/api/theme';
import { ErrorState } from '@/components/admin/ErrorState';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/hooks/useCan';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';

const NONE = 'none';

interface Values {
  title: string;
  slug: string;
  type: 'page' | 'post';
  parentId: string;
  published: boolean;
  isHomepage: boolean;
  headerTemplateId: string;
  footerTemplateId: string;
  metaTitle: string;
  metaDescription: string;
  noIndex: boolean;
}

function initialValues(page: Page, settings: StoredSeo): Values {
  return {
    title: page.title,
    slug: page.slug,
    type: page.type === 'post' ? 'post' : 'page',
    parentId: page.parentId ?? NONE,
    published: page.published,
    isHomepage: page.isHomepage,
    headerTemplateId: page.headerTemplateId ?? NONE,
    footerTemplateId: page.footerTemplateId ?? NONE,
    metaTitle: settings.seo?.metaTitle ?? '',
    metaDescription: settings.seo?.metaDescription ?? '',
    noIndex: settings.seo?.noIndex ?? false,
  };
}

export function PageSettingsSheet({ page, onClose }: { page: Page; onClose: () => void }) {
  const settings = useQuery({ queryKey: ['page-settings', page.id], queryFn: () => api.theme.getStoredSeo(page.id), gcTime: 0 });
  const [dirty, setDirty] = useState(false);
  const close = () => {
    if (!dirty || window.confirm(UNSAVED_MESSAGE)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="top-0 right-0 left-auto h-dvh max-h-dvh w-full max-w-md translate-x-0 translate-y-0 content-start overflow-y-auto rounded-none sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Page settings</DialogTitle>
          <DialogDescription>{page.title}. The content is edited in the builder.</DialogDescription>
        </DialogHeader>
        {settings.error && <ErrorState message={errorMessage(settings.error, 'Failed to load the settings')} onRetry={() => void settings.refetch()} />}
        {settings.isPending && <ListSkeleton />}
        {settings.data && (
          <SettingsForm page={page} stored={settings.data.settings} onDirty={setDirty} onCancel={close} onSaved={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SettingsForm({ page, stored, onDirty, onCancel, onSaved }: {
  page: Page;
  stored: StoredSeo;
  onDirty: (dirty: boolean) => void;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const client = useQueryClient();
  const canPublish = useCan('pages.publish');
  const canReadTemplates = useCan('templates.read');
  const [start] = useState(() => initialValues(page, stored));
  const [values, setValues] = useState(start);
  const dirty = JSON.stringify(values) !== JSON.stringify(start);
  useUnsavedChanges(dirty);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    const next = { ...values, [key]: value };
    setValues(next);
    onDirty(JSON.stringify(next) !== JSON.stringify(start));
  };

  const parents = usePageList({ type: 'page', tree: true, sortBy: 'title', sortOrder: 'asc' });
  const templates = useQuery({
    queryKey: ['templates', 'choices'],
    queryFn: () => api.templates.list({ limit: 100 }),
    enabled: canReadTemplates,
  });

  const save = useMutation({
    mutationFn: async () => {
      await api.pages.update(page.id, {
        title: values.title.trim(),
        slug: values.slug,
        type: values.type,
        parentId: values.type === 'page' && values.parentId !== NONE ? values.parentId : null,
        published: values.published,
        isHomepage: values.isHomepage,
      });
      if (values.headerTemplateId !== start.headerTemplateId || values.footerTemplateId !== start.footerTemplateId) {
        await api.templates.assign(page.id, {
          headerTemplateId: values.headerTemplateId === NONE ? null : values.headerTemplateId,
          footerTemplateId: values.footerTemplateId === NONE ? null : values.footerTemplateId,
        });
      }
      if (values.metaTitle !== start.metaTitle || values.metaDescription !== start.metaDescription || values.noIndex !== start.noIndex) {
        await api.theme.updateStoredSeo(page.id, {
          ...stored.seo, metaTitle: values.metaTitle, metaDescription: values.metaDescription, noIndex: values.noIndex,
        });
      }
    },
    onSuccess: () => {
      toast.success('Settings saved');
      onDirty(false);
      onSaved();
    },
    // A part may have been saved even when a later one failed
    onSettled: () => client.invalidateQueries({ queryKey: pageKeys.all }),
  });

  const templateSelect = (area: 'header' | 'footer', label: string) => {
    const key = area === 'header' ? 'headerTemplateId' : 'footerTemplateId';
    const choices = templates.data?.templates.filter((t) => t.templateType === area || t.templateType === 'custom') ?? [];
    return (
      <div className="space-y-1">
        <Label htmlFor={key}>{label}</Label>
        <Select value={values[key]} onValueChange={(value) => set(key, value)}>
          <SelectTrigger id={key}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>The site's {area}</SelectItem>
            {choices.map((t) => <SelectItem key={t.id} value={t.id}>{t.title}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    );
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="page-title">Title</Label>
        <Input id="page-title" value={values.title} maxLength={255} required onChange={(e) => set('title', e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="page-slug">Address</Label>
        <Input id="page-slug" value={values.slug} maxLength={255} required onChange={(e) => set('slug', e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="page-type">Type</Label>
        <Select value={values.type} onValueChange={(value) => set('type', value as Values['type'])}>
          <SelectTrigger id="page-type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="page">Page</SelectItem>
            <SelectItem value="post">Post</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {values.type === 'page' && (
        <div className="space-y-1">
          <Label htmlFor="page-parent">Parent page</Label>
          <Select value={values.parentId} onValueChange={(value) => set('parentId', value)}>
            <SelectTrigger id="page-parent"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No parent (top level)</SelectItem>
              {parents.data?.pages.filter((p) => p.id !== page.id).map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.title} ({p.path})</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="page-published">Published</Label>
        <Switch id="page-published" checked={values.published} disabled={!canPublish} onCheckedChange={(on) => set('published', on)} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="page-home">Homepage</Label>
        <Switch id="page-home" checked={values.isHomepage} disabled={!canPublish || start.isHomepage} onCheckedChange={(on) => set('isHomepage', on)} />
      </div>
      {canReadTemplates && (
        <>
          {templateSelect('header', 'Header template')}
          {templateSelect('footer', 'Footer template')}
        </>
      )}
      <fieldset className="space-y-3 border-t pt-3">
        <legend className="text-sm font-medium">Search engines</legend>
        <div className="space-y-1">
          <Label htmlFor="meta-title">Title in search results</Label>
          <Input id="meta-title" value={values.metaTitle} onChange={(e) => set('metaTitle', e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="meta-description">Description</Label>
          <Textarea id="meta-description" value={values.metaDescription} onChange={(e) => set('metaDescription', e.target.value)} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="no-index">Hide from search engines</Label>
          <Switch id="no-index" checked={values.noIndex} onCheckedChange={(on) => set('noIndex', on)} />
        </div>
      </fieldset>
      {save.error && <p role="alert" className="text-sm text-destructive">{errorMessage(save.error, 'Failed to save')}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" disabled={!dirty} loading={save.isPending}>Save</Button>
      </div>
    </form>
  );
}
