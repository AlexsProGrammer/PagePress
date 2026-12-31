// The input of one custom field. Groups and repeaters show the inputs of their own fields

import { lazy, Suspense, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { defaultValues, type FieldDefinition, type LinkValue } from '@pagepress/types';
import { useEntryList } from '@/api/entries';
import { MediaPickerDialog } from '@/components/builder/inspector/MediaPickerDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { t } from '@/i18n';

const RichTextEditor = lazy(() => import('@/components/builder/editor/RichTextEditor').then((m) => ({ default: m.RichTextEditor })));

type Values = Record<string, unknown>;

export interface Relation {
  id: string;
  title: string;
  deleted?: boolean;
}

interface Props {
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  /** Unique on the form */
  id: string;
  errors: Record<string, string>;
  /** Titles of what relations refer to */
  relations: Relation[];
  /** The key of the field as errors name it, such as `rows.0.name` */
  path: string;
}

/** One or several files from the media library */
function FileInput({ field, value, onChange, id }: Pick<Props, 'field' | 'value' | 'onChange' | 'id'>) {
  const [open, setOpen] = useState(false);
  const many = field.type === 'gallery';
  const urls = many ? (Array.isArray(value) ? value as string[] : []) : typeof value === 'string' && value ? [value] : [];
  return (
    <div className="space-y-2">
      {urls.map((url, index) => (
        <div key={`${url}-${index}`} className="flex items-center gap-2 text-sm">
          {field.type !== 'file' && <img src={url} alt="" className="h-12 w-12 rounded border object-cover" />}
          <span className="min-w-0 flex-1 truncate">{url}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Remove {{url}}', { url: url })}
            onClick={() => onChange(many ? urls.filter((_, i) => i !== index) : undefined)}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" id={id} variant="outline" size="sm" onClick={() => setOpen(true)}>
        {many ? t('Add image') : t('Choose {{type}}', { type: field.type })}
      </Button>
      {open && (
        <MediaPickerDialog open onOpenChange={setOpen} accept={field.type === 'file' ? 'all' : 'image'}
          onSelect={(media) => onChange(many ? [...urls, media.url] : media.url)} />
      )}
    </div>
  );
}

function RelationInput({ field, value, onChange, id, relations }: Pick<Props, 'field' | 'value' | 'onChange' | 'id' | 'relations'>) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Relation[]>([]);
  const ids = Array.isArray(value) ? value as string[] : [];
  const found = useEntryList({ type: field.target!, search: search || undefined, limit: 20, sortBy: 'title', sortOrder: 'asc' });
  const titleOf = (one: string) => [...relations, ...picked].find((relation) => relation.id === one)
    ?? found.data?.entries.find((entry) => entry.id === one);
  return (
    <div className="space-y-2">
      {ids.map((one) => {
        const relation = titleOf(one);
        return (
          <div key={one} className="flex items-center gap-2 text-sm">
            <span className="flex-1">{relation?.title ?? one}{relation && 'deleted' in relation && relation.deleted ? t(' (in the trash)') : ''}</span>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Remove {{value}}', { value: relation?.title ?? one })}
              onClick={() => onChange(ids.filter((other) => other !== one))}><Trash2 /></Button>
          </div>
        );
      })}
      <Input aria-label={t('Search for {{label}}', { label: field.label })} placeholder={t('Search...')} value={search} onChange={(event) => setSearch(event.target.value)} />
      <select
        id={id}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm"
        value=""
        onChange={(event) => {
          const entry = found.data?.entries.find((one) => one.id === event.target.value);
          if (!entry) return;
          setPicked([...picked, entry]);
          onChange(field.multiple ? [...ids, entry.id] : [entry.id]);
        }}
      >
        <option value="">{t('Add an entry...')}</option>
        {found.data?.entries.filter((entry) => !ids.includes(entry.id)).map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
      </select>
    </div>
  );
}

function Control(props: Props) {
  const { field, value, onChange, id, errors, relations, path } = props;
  const text = typeof value === 'string' ? value : '';
  switch (field.type) {
    case 'text': return <Input id={id} value={text} onChange={(e) => onChange(e.target.value)} />;
    case 'longtext': return <Textarea id={id} rows={5} value={text} onChange={(e) => onChange(e.target.value)} />;
    case 'richtext':
      return (
        <div id={id} className="rounded-md border">
          <Suspense fallback={<p className="p-3 text-sm text-muted-foreground">{t('Loading...')}</p>}>
            <RichTextEditor content={text} onChange={onChange} autoFocus={false} />
          </Suspense>
        </div>
      );
    case 'number':
      return <Input id={id} type="number" step="any" value={typeof value === 'number' ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />;
    case 'switch': return <Switch id={id} checked={value === true} onCheckedChange={onChange} />;
    case 'date': return <Input id={id} type="date" value={text} onChange={(e) => onChange(e.target.value)} />;
    case 'colour':
      return (
        <div className="flex gap-2">
          <input type="color" aria-label={`${field.label} picker`} className="h-9 w-12 rounded border"
            value={/^#[0-9a-f]{6}$/i.test(text) ? text : '#000000'} onChange={(e) => onChange(e.target.value)} />
          <Input id={id} value={text} placeholder="#336699" onChange={(e) => onChange(e.target.value)} />
        </div>
      );
    case 'select': {
      const chosen = Array.isArray(value) ? value as string[] : [];
      if (field.multiple) {
        return (
          <div id={id} role="group" aria-label={field.label} className="flex flex-wrap gap-3">
            {field.options?.map((option) => (
              <label key={option.value} className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={chosen.includes(option.value)}
                  onChange={(e) => onChange(e.target.checked ? [...chosen, option.value] : chosen.filter((v) => v !== option.value))} />
                {option.label}
              </label>
            ))}
          </div>
        );
      }
      return (
        <select id={id} className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={text} onChange={(e) => onChange(e.target.value)}>
          <option value="">-</option>
          {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      );
    }
    case 'link': {
      const link = (value ?? { url: '' }) as LinkValue;
      const set = (part: Partial<LinkValue>) => onChange({ ...link, ...part });
      return (
        <div className="space-y-2">
          <Input id={id} placeholder={t('https:// or /address')} value={link.url} onChange={(e) => set({ url: e.target.value })} />
          <Input aria-label={`${field.label} text`} placeholder={t('Link text')} value={link.label ?? ''} onChange={(e) => set({ label: e.target.value })} />
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={link.newTab ?? false} onChange={(e) => set({ newTab: e.target.checked })} />{' '}{t('Open in a new tab')}
          </label>
        </div>
      );
    }
    case 'image': case 'gallery': case 'file': return <FileInput {...props} />;
    case 'relation': return <RelationInput {...props} />;
    case 'group':
      return (
        <div className="space-y-3 rounded-md border p-3">
          <Fields fields={field.fields ?? []} values={(value ?? {}) as Values} onChange={onChange} idPrefix={id} errors={errors} relations={relations} path={`${path}.`} />
        </div>
      );
    case 'repeater': {
      const rows = Array.isArray(value) ? value as Values[] : [];
      const move = (from: number, to: number) => {
        const next = [...rows];
        next.splice(to, 0, ...next.splice(from, 1));
        onChange(next);
      };
      return (
        <div className="space-y-2">
          {rows.map((row, index) => (
            <div key={index} className="space-y-3 rounded-md border p-3">
              <div className="flex justify-end gap-1">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Move {{label}} {{value}} up', { label: field.label, value: index + 1 })} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Move {{label}} {{value}} down', { label: field.label, value: index + 1 })} disabled={index === rows.length - 1} onClick={() => move(index, index + 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Remove {{label}} {{value}}', { label: field.label, value: index + 1 })} onClick={() => onChange(rows.filter((_, i) => i !== index))}><Trash2 /></Button>
              </div>
              <Fields fields={field.fields ?? []} values={row} idPrefix={`${id}-${index}`} errors={errors} relations={relations} path={`${path}.${index}.`}
                onChange={(next) => onChange(rows.map((other, i) => (i === index ? next : other)))} />
            </div>
          ))}
          <Button type="button" id={id} variant="outline" size="sm" onClick={() => onChange([...rows, defaultValues(field.fields ?? [])])}>
            {t('Add to {{label}}', { label: field.label })}
          </Button>
        </div>
      );
    }
  }
}

export function Fields({ fields, values, onChange, idPrefix, errors, relations, path = '' }: {
  fields: FieldDefinition[];
  values: Values;
  onChange: (values: Values) => void;
  idPrefix: string;
  errors: Record<string, string>;
  relations: Relation[];
  path?: string;
}) {
  return (
    <>
      {fields.map((field) => {
        const id = `${idPrefix}-${field.key}`;
        const at = `${path}${field.key}`;
        return (
          <div key={field.id} className="space-y-1">
            <Label htmlFor={id}>{field.label}{field.required && ' *'}</Label>
            <Control field={field} value={values[field.key]} id={id} errors={errors} relations={relations} path={at}
              onChange={(value) => onChange({ ...values, [field.key]: value })} />
            {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
            {errors[at] && <p role="alert" className="text-sm text-destructive">{errors[at]}</p>}
          </div>
        );
      })}
    </>
  );
}
