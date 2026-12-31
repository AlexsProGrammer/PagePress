// Content types: their fields, settings, categories, export and import

import { useState } from 'react';
import { DataRules } from '@/components/members/DataRules';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, GripVertical, Trash2, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { CONTAINER_TYPES, FIELD_TYPES, type ContentType, type FieldDefinition, type FieldType } from '@pagepress/types';
import { api, ApiError } from '@/api';
import { contentTypeKeys, useContentTypes, type ChangePreview } from '@/api/entries';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { PageHeader } from '@/components/admin/PageHeader';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDocumentTitle } from '@/app/useDocumentTitle';
import { errorMessage } from '@/lib/format';
import { slugFrom } from '@/lib/slug';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { LanguageBadge, TranslationsButton } from '@/components/Translations';
import { useLanguages } from '@/hooks/useLanguages';

const LABELS: Record<FieldType, string> = {
  text: t('Text'), longtext: t('Long text'), richtext: t('Rich text'), number: t('Number'), switch: t('Switch'), date: t('Date'), select: t('Select'),
  colour: t('Colour'), link: t('Link'), image: t('Image'), gallery: t('Gallery'), file: t('File'), relation: t('Relation'), repeater: t('Repeater'), group: t('Group'),
};

const keyFrom = (label: string) => slugFrom(label).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 40);
const newId = () => `f${crypto.randomUUID().slice(0, 12)}`;
const newField = (type: FieldType, count: number): FieldDefinition => ({
  id: newId(), key: `field_${count + 1}`, type, label: `${LABELS[type]} ${count + 1}`,
});

export function ContentTypesPage() {
  useDocumentTitle(t('Content types'));
  const client = useQueryClient();
  const types = useContentTypes();
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const current = types.data?.find((type) => type.slug === chosen);
  const refreshUser = useAuthStore((state) => state.refreshUser);
  // A new type brings new permissions with it
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: contentTypeKeys.all }), refreshUser()]);
  const failed = (error: unknown) => toast.error(errorMessage(error, t('The action failed')));

  const create = useMutation({
    mutationFn: () => api.contentTypes.create({ slug: slugFrom(name).slice(0, 40), name: name.trim() }),
    onSuccess: async ({ type }) => { setName(''); await refresh(); setChosen(type.slug); },
    onError: failed,
  });
  const importType = useMutation({
    mutationFn: async (file: File) => api.contentTypes.import(JSON.parse(await file.text())),
    onSuccess: async ({ type }) => { toast.success(t('Imported {{name}}', { name: type.name })); await refresh(); setChosen(type.slug); },
    onError: failed,
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('Content types')} description={t('Your own kinds of content, such as projects, jobs or products')} />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-1 pt-6">
              {types.isPending && <ListSkeleton />}
              {types.data?.map((type) => (
                <Button key={type.id} variant={type.slug === chosen ? 'secondary' : 'ghost'} className="w-full justify-start" onClick={() => setChosen(type.slug)}>
                  {type.name}
                </Button>
              ))}
            </CardContent>
          </Card>
          <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (name.trim()) create.mutate(); }}>
            <Label htmlFor="type-name">{t('New type')}</Label>
            <Input id="type-name" placeholder={t('Projects')} value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
            <Button type="submit" disabled={!name.trim()} loading={create.isPending}>{t('Create type')}</Button>
          </form>
          <div className="space-y-1">
            <Label htmlFor="type-import">{t('Import a definition')}</Label>
            <Input id="type-import" type="file" accept="application/json" onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) importType.mutate(file);
              event.target.value = '';
            }} />
          </div>
          <Taxonomies />
        </div>
        {current
          ? <TypeEditor key={`${current.id}:${JSON.stringify(current)}`} type={current} types={types.data!} onDeleted={() => { setChosen(null); void refresh(); }} />
          : <p className="text-sm text-muted-foreground">{t('Choose a type to edit it.')}</p>}
      </div>
    </div>
  );
}

function FieldList({ fields, onChange, types, nested = false }: {
  fields: FieldDefinition[];
  onChange: (fields: FieldDefinition[]) => void;
  types: ContentType[];
  nested?: boolean;
}) {
  const { multilingual } = useLanguages();
  const [dragged, setDragged] = useState<number | null>(null);
  const [adding, setAdding] = useState<FieldType>('text');
  const move = (from: number, to: number) => {
    const next = [...fields];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  const available = FIELD_TYPES.filter((type) => !nested || (!CONTAINER_TYPES.includes(type) && type !== 'relation'));

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {fields.map((field, index) => {
          const set = (part: Partial<FieldDefinition>) => onChange(fields.map((one, i) => (i === index ? { ...one, ...part } : one)));
          const id = `def-${field.id}`;
          return (
            <li
              key={field.id}
              className="space-y-2 rounded-md border bg-background p-3"
              onDragOver={(event) => { if (dragged !== null) event.preventDefault(); }}
              onDrop={(event) => {
                if (dragged === null) return;
                event.preventDefault();
                event.stopPropagation();
                move(dragged, index);
                setDragged(null);
              }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  draggable
                  aria-hidden
                  className="cursor-grab"
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', field.id); setDragged(index); }}
                  onDragEnd={() => setDragged(null)}
                ><GripVertical className="size-4" /></span>
                <Input className="w-44" aria-label={t('Label')} value={field.label} onChange={(e) => set({ label: e.target.value })} />
                <Input className="w-36 font-mono text-xs" aria-label={t('Key')} value={field.key} disabled={field.locked} onChange={(e) => set({ key: e.target.value })} />
                <select aria-label={t('Field type')} className="h-9 rounded-md border bg-background px-2 text-sm" value={field.type} disabled={field.locked}
                  onChange={(e) => set({ type: e.target.value as FieldType })}>
                  {available.map((type) => <option key={type} value={type}>{LABELS[type]}</option>)}
                </select>
                <label className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={field.required ?? false} onChange={(e) => set({ required: e.target.checked })} />{' '}{t('Required')}
                </label>
                {!nested && multilingual && (
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={field.shared ?? false} onChange={(e) => set({ shared: e.target.checked })} />{' '}{t('Same in all languages')}
                  </label>
                )}
                <span className="ml-auto flex gap-1">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Move {{label}} up', { label: field.label })} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Move {{label}} down', { label: field.label })} disabled={index === fields.length - 1} onClick={() => move(index, index + 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Remove field {{label}}', { label: field.label })} disabled={field.locked} onClick={() => onChange(fields.filter((_, i) => i !== index))}><Trash2 /></Button>
                </span>
              </div>
              <Input aria-label={t('Help text of {{label}}', { label: field.label })} placeholder={t('Help text')} value={field.help ?? ''} onChange={(e) => set({ help: e.target.value || undefined })} />
              {field.type === 'select' && (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-options`}>{t('Options, one per line')}</Label>
                  <textarea id={`${id}-options`} rows={3} className="w-full rounded-md border bg-background p-2 text-sm"
                    defaultValue={(field.options ?? []).map((option) => option.label).join('\n')}
                    onChange={(e) => set({
                      options: e.target.value.split('\n').map((line) => line.trim()).filter(Boolean).map((label) => (
                        field.options?.find((option) => option.label === label) ?? { value: slugFrom(label) || label, label }
                      )),
                    })} />
                </div>
              )}
              {(field.type === 'select' || field.type === 'relation') && (
                <label className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={field.multiple ?? false} onChange={(e) => set({ multiple: e.target.checked })} />{' '}{t('Several can be chosen')}
                </label>
              )}
              {field.type === 'relation' && (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-target`}>{t('Refers to')}</Label>
                  <select id={`${id}-target`} className="h-9 rounded-md border bg-background px-2 text-sm" value={field.target ?? ''} onChange={(e) => set({ target: e.target.value || undefined })}>
                    <option value="">{t('Choose a type')}</option>
                    {types.map((type) => <option key={type.id} value={type.slug}>{type.name}</option>)}
                  </select>
                </div>
              )}
              {CONTAINER_TYPES.includes(field.type) && (
                <div className="border-l-2 pl-3">
                  <FieldList fields={field.fields ?? []} onChange={(inner) => set({ fields: inner })} types={types} nested />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        <select aria-label={nested ? t('New sub-field type') : t('New field type')} className="h-9 rounded-md border bg-background px-2 text-sm" value={adding} onChange={(e) => setAdding(e.target.value as FieldType)}>
          {available.map((type) => <option key={type} value={type}>{LABELS[type]}</option>)}
        </select>
        <Button type="button" variant="outline" onClick={() => onChange([...fields, newField(adding, fields.length)])}>
          {nested ? t('Add sub-field') : t('Add field')}
        </Button>
      </div>
    </div>
  );
}

/** What belongs to a type of the field is sent, and nothing left over from another one */
function cleaned(field: FieldDefinition): FieldDefinition {
  const { options, multiple, target, fields, ...rest } = field;
  return {
    ...rest,
    key: rest.key || keyFrom(rest.label),
    ...(field.type === 'select' ? { options, multiple } : {}),
    ...(field.type === 'relation' ? { target, multiple } : {}),
    ...(CONTAINER_TYPES.includes(field.type) ? { fields: (fields ?? []).map(cleaned) } : {}),
  };
}

function TypeEditor({ type, types, onDeleted }: { type: ContentType; types: ContentType[]; onDeleted: () => void }) {
  const client = useQueryClient();
  const [name, setName] = useState(type.name);
  const [fields, setFields] = useState(type.fields);
  const [settings, setSettings] = useState(type.settings);
  const [preview, setPreview] = useState<ChangePreview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const taxonomies = useQuery({ queryKey: contentTypeKeys.taxonomies, queryFn: async () => (await api.contentTypes.taxonomies()).taxonomies });

  const save = useMutation({
    mutationFn: (confirmRemove: boolean) => api.contentTypes.update(type.slug, { name: name.trim(), fields: fields.map(cleaned), settings, confirmRemove }),
    onSuccess: () => {
      toast.success(t('Type saved'));
      setPreview(null);
      void client.invalidateQueries({ queryKey: contentTypeKeys.all });
    },
    onError: (error) => {
      const found = error instanceof ApiError ? (error.data?.details as { preview?: ChangePreview } | undefined)?.preview : undefined;
      if (found) setPreview(found);
      else toast.error(errorMessage(error, t('Could not save')));
    },
  });
  const other = useMutation({
    mutationFn: async (what: 'export' | 'clean' | 'delete') => {
      if (what === 'export') {
        const { definition } = await api.contentTypes.export(type.slug);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(definition, null, 2)], { type: 'application/json' }));
        link.download = `${type.slug}.content-type.json`;
        link.click();
        URL.revokeObjectURL(link.href);
      } else if (what === 'clean') {
        const { changed } = await api.contentTypes.clean(type.slug);
        toast.success(t('Cleaned {{changed}} entries', { changed: changed }));
      } else {
        await api.contentTypes.delete(type.slug);
        onDeleted();
      }
    },
    onError: (error) => toast.error(errorMessage(error, t('The action failed'))),
  });
  const blocked = preview?.converted.some((change) => change.failed > 0) ?? false;

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(false); }}>
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="space-y-1">
            <Label htmlFor="def-name">{t('Name')}</Label>
            <Input id="def-name" value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.public} onChange={(e) => setSettings({ ...settings, public: e.target.checked })} />
            {t('Entries have a public address')}
          </label>
          {settings.public && type.slug !== 'post' && (
            <div className="space-y-1">
              <Label htmlFor="def-base">{t('Base address')}</Label>
              <Input id="def-base" placeholder={`/${type.slug}`} value={settings.basePath ?? ''} onChange={(e) => setSettings({ ...settings, basePath: e.target.value || undefined })} />
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.builder} disabled={type.slug === 'post'} onChange={(e) => setSettings({ ...settings, builder: e.target.checked })} />
            {t('The body is edited in the builder')}
          </label>
          <DataRules value={settings.access} fields={fields} onChange={(access) => setSettings({ ...settings, access })} />
          {!!taxonomies.data?.length && (
            <fieldset className="flex flex-wrap gap-3">
              <legend className="text-sm font-medium">{t('Categories and tags')}</legend>
              {taxonomies.data.map((taxonomy) => (
                <label key={taxonomy.id} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={settings.taxonomies.includes(taxonomy.slug)}
                    onChange={(e) => setSettings({
                      ...settings,
                      taxonomies: e.target.checked ? [...settings.taxonomies, taxonomy.slug] : settings.taxonomies.filter((s) => s !== taxonomy.slug),
                    })} />
                  {taxonomy.name}
                </label>
              ))}
            </fieldset>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 pt-6">
          <h2 className="font-semibold">{t('Fields')}</h2>
          <FieldList fields={fields} onChange={setFields} types={types} />
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={save.isPending}>{t('Save type')}</Button>
        <Button type="button" variant="outline" onClick={() => other.mutate('export')}>{t('Export')}</Button>
        <Button type="button" variant="outline" onClick={() => other.mutate('clean')}>{t('Delete data of removed fields')}</Button>
        {type.source === 'user' && <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}>{t('Delete type')}</Button>}
      </div>

      {preview && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setPreview(null)}
          title={blocked ? t('Some values cannot be converted') : t('Apply these changes?')}
          description={[
            ...preview.removed.map((change) => `"${change.label}" is removed. The data of ${change.entries} entries is kept until you delete it.`),
            ...preview.converted.map((change) => (change.failed
              ? `"${change.label}" (${change.from} to ${change.to}): ${change.failed} values cannot be converted, such as ${change.samples.join(', ')}`
              : `"${change.label}" is converted from ${change.from} to ${change.to}.`)),
          ].join(' ')}
          confirmLabel={blocked ? t('Close') : t('Apply')}
          busy={save.isPending}
          onConfirm={() => (blocked ? setPreview(null) : save.mutate(true))}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('Delete this type?')}
        description={t('A type can only be deleted once it has no entries.')}
        confirmLabel={t('Delete type')}
        busy={other.isPending}
        onConfirm={() => { setDeleting(false); other.mutate('delete'); }}
      />
    </form>
  );
}

function Taxonomies() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: contentTypeKeys.taxonomies, queryFn: async () => (await api.contentTypes.taxonomies()).taxonomies });
  const [name, setName] = useState('');
  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => client.invalidateQueries({ queryKey: contentTypeKeys.taxonomies }),
    onError: (error) => toast.error(errorMessage(error, t('The action failed'))),
  });

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <h2 className="font-semibold">{t('Categories and tags')}</h2>
        {query.data?.map((taxonomy) => (
          <div key={taxonomy.id} className="space-y-1 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">{taxonomy.name}</span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Delete {{name}}', { name: taxonomy.name })}
                onClick={() => { if (window.confirm(t('Delete "{{name}}" with all its terms?', { name: taxonomy.name }))) change.mutate(() => api.contentTypes.deleteTaxonomy(taxonomy.id)); }}><Trash2 /></Button>
            </div>
            <ul>
              {taxonomy.terms.map((term) => (
                <li key={term.id} className="flex items-center justify-between pl-2">
                  <span className="min-w-0 flex-1">{term.name}<LanguageBadge locale={term.locale} /></span>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Rename {{name}}', { name: term.name })}
                    onClick={() => {
                      const name = window.prompt(t('New name of {{name}}', { name: term.name }), term.name)?.trim();
                      if (name && name !== term.name) change.mutate(() => api.contentTypes.renameTerm(term.id, name));
                    }}><Pencil /></Button>
                  <TranslationsButton kind="term" id={term.id} title={term.name} size="sm" variant="ghost" />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Delete {{name}}', { name: term.name })} onClick={() => change.mutate(() => api.contentTypes.deleteTerm(term.id))}><Trash2 /></Button>
                </li>
              ))}
            </ul>
            <form onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const value = new FormData(form).get('term')?.toString().trim();
              if (value) change.mutate(() => api.contentTypes.createTerm(taxonomy.id, value).then(() => form.reset()));
            }}>
              <Input name="term" aria-label={t('New term in {{name}}', { name: taxonomy.name })} placeholder={t('Add, then press Enter')} />
            </form>
          </div>
        ))}
        <form className="flex gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) change.mutate(() => api.contentTypes.createTaxonomy(name.trim()).then(() => setName('')));
        }}>
          <Input aria-label={t('New category group')} placeholder={t('Topics')} value={name} onChange={(event) => setName(event.target.value)} />
          <Button type="submit" variant="outline">{t('Add')}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
