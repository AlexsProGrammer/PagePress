// The form of one entry: its fields, address, categories and publishing

import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { buildEntrySchema, type ContentType } from '@pagepress/types';
import { api, ApiError } from '@/api';
import { contentTypeKeys, entryKeys, useContentTypes, type Entry } from '@/api/entries';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { HistoryDialog } from '@/components/builder/versions/HistoryDialog';
import { Fields } from '@/components/content/FieldInput';
import { ScheduleDialog } from '@/components/pages/ScheduleDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDocumentTitle } from '@/app/useDocumentTitle';
import { useContentCan } from '@/hooks/useContentCan';
import { useCan } from '@/hooks/useCan';
import { useTimeZone } from '@/hooks/useTimeZone';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { toastTrashed } from '@/lib/trashActions';

export function EntryEditorPage() {
  const { id } = useParams<{ type: string; id: string }>();
  const entry = useQuery({ queryKey: ['entry', id], queryFn: async () => (await api.entries.get(id!)).entry, gcTime: 0, refetchOnWindowFocus: false });
  const types = useContentTypes();
  const type = types.data?.find((one) => one.slug === entry.data?.type);
  if (entry.error) return <ErrorState message={errorMessage(entry.error, 'Failed to load the entry')} onRetry={() => void entry.refetch()} />;
  if (!entry.data || !type) return <ListSkeleton />;
  // A new form after each save, so that it starts from what is stored
  return <EntryForm key={`${entry.data.id}:${entry.data.version}:${entry.data.updatedAt}`} entry={entry.data} type={type} />;
}

interface Values {
  title: string;
  slug: string;
  data: Record<string, unknown>;
  termIds: string[];
  headerTemplateId: string;
  footerTemplateId: string;
  metaTitle: string;
  metaDescription: string;
  noIndex: boolean;
}

function EntryForm({ entry, type }: { entry: Entry; type: ContentType }) {
  useDocumentTitle(entry.title);
  const navigate = useNavigate();
  const client = useQueryClient();
  const can = useContentCan(type.slug);
  const canReadTemplates = useCan('templates.read');
  const timeZone = useTimeZone();
  const seo = useQuery({ queryKey: ['page-settings', entry.id], queryFn: () => api.theme.getStoredSeo(entry.id), gcTime: 0 });
  const taxonomies = useQuery({
    queryKey: contentTypeKeys.taxonomies, queryFn: async () => (await api.contentTypes.taxonomies()).taxonomies,
    enabled: type.settings.taxonomies.length > 0,
  });
  const templates = useQuery({ queryKey: ['templates', 'choices'], queryFn: () => api.templates.list({ limit: 100 }), enabled: canReadTemplates });

  const [edits, setEdits] = useState<Partial<Values>>({});
  const stored = seo.data?.settings.seo;
  const start: Values = {
    title: entry.title, slug: entry.slug, data: entry.data, termIds: entry.termIds,
    headerTemplateId: entry.headerTemplateId ?? '', footerTemplateId: entry.footerTemplateId ?? '',
    metaTitle: stored?.metaTitle ?? '', metaDescription: stored?.metaDescription ?? '', noIndex: stored?.noIndex ?? false,
  };
  const values = { ...start, ...edits };
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setEdits({ ...edits, [key]: value });
  const changed = (key: keyof Values) => JSON.stringify(values[key]) !== JSON.stringify(start[key]);
  const dirty = (Object.keys(start) as Array<keyof Values>).some(changed);
  useUnsavedChanges(dirty);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<'history' | 'schedule' | 'discard' | null>(null);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['entry', entry.id] });
    void client.invalidateQueries({ queryKey: entryKeys.all });
  };

  /** Store what was changed. Returns false when a value does not fit */
  const store = async (publishing: boolean): Promise<boolean> => {
    const parsed = buildEntrySchema(type.fields, { draft: !publishing }).safeParse(values.data);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])));
      toast.error('Some values do not fit');
      return false;
    }
    setErrors({});
    if (['title', 'slug', 'data', 'termIds', 'headerTemplateId', 'footerTemplateId'].some((key) => changed(key as keyof Values))) {
      await api.entries.update(entry.id, {
        ...(changed('title') ? { title: values.title.trim() } : {}),
        ...(changed('slug') ? { slug: values.slug } : {}),
        ...(changed('data') ? { data: values.data, baseVersion: entry.version } : {}),
        ...(changed('termIds') ? { termIds: values.termIds } : {}),
        ...(changed('headerTemplateId') ? { headerTemplateId: values.headerTemplateId || null } : {}),
        ...(changed('footerTemplateId') ? { footerTemplateId: values.footerTemplateId || null } : {}),
      });
    }
    if (changed('metaTitle') || changed('metaDescription') || changed('noIndex')) {
      await api.theme.updateStoredSeo(entry.id, {
        ...stored, metaTitle: values.metaTitle, metaDescription: values.metaDescription, noIndex: values.noIndex,
      });
    }
    return true;
  };

  const action = useMutation({
    mutationFn: async (what: 'save' | 'publish' | 'unpublish' | 'discard' | 'duplicate' | 'delete' | { restore: string }) => {
      if (typeof what === 'object') await api.entries.restoreRevision(entry.id, what.restore);
      else if (what === 'save') return (await store(false)) ? 'Saved' : null;
      else if (what === 'publish') {
        if (!(await store(true))) return null;
        await api.entries.publish(entry.id);
      } else if (what === 'unpublish') await api.entries.unpublish(entry.id);
      else if (what === 'discard') await api.entries.discardDraft(entry.id);
      else if (what === 'duplicate') {
        const copy = await api.entries.duplicate(entry.id);
        navigate(`/content/${type.slug}/${copy.entry.id}`);
      } else {
        await api.entries.delete(entry.id);
        setEdits({});
        toastTrashed(`Moved "${entry.title}" to the trash`, [{ id: entry.id, kind: 'entry' }], client);
        navigate(type.slug === 'post' ? '/posts' : `/content/${type.slug}`);
        return null;
      }
      return { publish: 'Published', unpublish: 'Taken offline', discard: 'Changes discarded', duplicate: 'Duplicated' }[what as 'publish'] ?? 'Restored';
    },
    onSuccess: (message) => {
      if (!message) return;
      toast.success(message);
      setDialog(null);
      setEdits({});
      refresh();
    },
    onError: (error) => {
      const details = error instanceof ApiError ? error.data?.details as Record<string, unknown> | undefined : undefined;
      if (details) {
        setErrors(Object.fromEntries(Object.entries(details).flatMap(([key, value]) => (Array.isArray(value) ? [[key, String(value[0])]] : []))));
      }
      toast.error(errorMessage(error, 'The action failed'));
    },
  });
  const busy = action.isPending;

  const templateSelect = (area: 'header' | 'footer') => (
    <div className="space-y-1">
      <Label htmlFor={`entry-${area}`}>{area === 'header' ? 'Header' : 'Footer'}</Label>
      <select id={`entry-${area}`} className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        value={values[`${area}TemplateId`]} onChange={(event) => set(`${area}TemplateId`, event.target.value)}>
        <option value="">The default</option>
        {templates.data?.templates.filter((t) => t.templateType === area || t.templateType === 'custom').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
      </select>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title={entry.title} description={type.name}>
        <Badge variant={entry.published ? 'default' : 'secondary'}>{!entry.published ? 'Draft' : entry.hasDraft ? 'Changed' : 'Published'}</Badge>
        {type.settings.builder && can('update') && (
          <Button asChild variant="outline"><Link to={`/entries/${entry.id}/edit`}>Edit in Builder</Link></Button>
        )}
        <Button asChild variant="outline"><a href={api.entries.previewUrl(entry.id)} target="_blank" rel="noreferrer">Preview</a></Button>
        {entry.published && entry.path && <Button asChild variant="outline"><a href={entry.path} target="_blank" rel="noreferrer">View</a></Button>}
      </PageHeader>

      <form
        className="grid gap-4 lg:grid-cols-[2fr_1fr]"
        noValidate
        onSubmit={(event) => { event.preventDefault(); action.mutate('save'); }}
      >
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="space-y-1">
              <Label htmlFor="entry-title">Title</Label>
              <Input id="entry-title" value={values.title} maxLength={255} required onChange={(e) => set('title', e.target.value)} />
            </div>
            <Fields fields={type.fields} values={values.data} onChange={(data) => set('data', data)} idPrefix="field" errors={errors} relations={entry.relations} />
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-wrap gap-2 pt-6">
              <Button type="submit" variant="outline" disabled={!dirty || busy || !can('update')}>Save draft</Button>
              {can('publish') && (
                <Button type="button" disabled={busy || (entry.published && !entry.hasDraft && !dirty)} onClick={() => action.mutate('publish')}>Publish</Button>
              )}
              {can('publish') && entry.published && <Button type="button" variant="outline" disabled={busy} onClick={() => action.mutate('unpublish')}>Unpublish</Button>}
              {can('publish') && <Button type="button" variant="ghost" onClick={() => setDialog('schedule')}>Schedule…</Button>}
              <Button type="button" variant="ghost" onClick={() => setDialog('history')}>History</Button>
              {entry.hasDraft && can('update') && <Button type="button" variant="ghost" onClick={() => setDialog('discard')}>Discard changes</Button>}
              {can('create') && <Button type="button" variant="ghost" disabled={busy} onClick={() => action.mutate('duplicate')}>Duplicate</Button>}
              {can('delete') && <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => action.mutate('delete')}>Move to trash</Button>}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-4 pt-6">
              {type.settings.public && (
                <div className="space-y-1">
                  <Label htmlFor="entry-slug">Address</Label>
                  <Input id="entry-slug" value={values.slug} maxLength={255} required onChange={(e) => set('slug', e.target.value)} />
                  {entry.path && <p className="break-all text-xs text-muted-foreground">{entry.path}</p>}
                </div>
              )}
              {taxonomies.data?.filter((taxonomy) => type.settings.taxonomies.includes(taxonomy.slug)).map((taxonomy) => (
                <fieldset key={taxonomy.id} className="space-y-1">
                  <legend className="text-sm font-medium">{taxonomy.name}</legend>
                  {taxonomy.terms.map((term) => (
                    <label key={term.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={values.termIds.includes(term.id)}
                        onChange={(e) => set('termIds', e.target.checked ? [...values.termIds, term.id] : values.termIds.filter((t) => t !== term.id))} />
                      {term.name}
                    </label>
                  ))}
                </fieldset>
              ))}
              {canReadTemplates && <>{templateSelect('header')}{templateSelect('footer')}</>}
              <div className="space-y-1">
                <Label htmlFor="entry-meta-title">Search title</Label>
                <Input id="entry-meta-title" value={values.metaTitle} onChange={(e) => set('metaTitle', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="entry-meta-description">Search description</Label>
                <Textarea id="entry-meta-description" rows={3} value={values.metaDescription} onChange={(e) => set('metaDescription', e.target.value)} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={values.noIndex} onChange={(e) => set('noIndex', e.target.checked)} /> Hide from search engines
              </label>
            </CardContent>
          </Card>
        </div>
      </form>

      {dialog === 'history' && <HistoryDialog pageId={entry.id} kind="entry" onClose={() => setDialog(null)} onRestore={(restore) => action.mutate({ restore })} />}
      {dialog === 'schedule' && <ScheduleDialog page={{ ...entry, entry: true }} timeZone={timeZone} onClose={() => { setDialog(null); refresh(); }} />}
      <ConfirmDialog
        open={dialog === 'discard'}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Discard changes?"
        description="The entry goes back to the published version. Your changes are kept in History."
        confirmLabel="Discard"
        busy={busy}
        onConfirm={() => action.mutate('discard')}
      />
    </div>
  );
}
