// One menu: its entries as a list that is dragged or moved with buttons, and saved as a whole

import { useState, type DragEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, GripVertical, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { menuSaveSchema, type Menu, type MenuTarget, type VisibilityRules } from '@pagepress/types';
import { api } from '@/api';
import { menuKeys } from '@/api/menus';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { VisibilityRulesEditor } from '@/components/builder/dynamic/ConditionsPanel';
import { createDefaultVisibilityRules } from '@/components/builder/dynamic/types';
import { flatten, move, nest, newKey, remove, shift, type Place, type Row, type Shift } from './menuTree';
import { t } from '@/i18n';

type Target = MenuTarget & { kind?: string };

const TYPE_LABELS: Record<Row['type'], string> = { page: t('Page'), entry: t('Entry'), url: t('Link'), heading: t('Heading') };

const blank = (change: Partial<Row>): Row => ({
  key: newKey(), depth: 0, type: 'url', label: '', targetId: null, url: '', newTab: false, cssClass: '', conditions: null, ...change,
});

function placeOf(event: DragEvent<HTMLElement>): Place {
  const box = event.currentTarget.getBoundingClientRect();
  const at = (event.clientY - box.top) / box.height;
  return at < 0.3 ? 'before' : at > 0.7 ? 'after' : 'inside';
}

export function MenuEditor({ menu }: { menu: Menu }) {
  const client = useQueryClient();
  const [name, setName] = useState(menu.name);
  const [rows, setRows] = useState(() => flatten(menu.items));
  const [targets, setTargets] = useState<Record<string, Target>>(menu.targets);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ key: string; place: Place } | null>(null);
  useUnsavedChanges(dirty);

  const change = (next: Row[]) => { setRows(next); setDirty(true); };
  const update = (key: string, values: Partial<Row>) => change(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));
  const add = (row: Row) => change([...rows, row]);

  const save = useMutation({
    mutationFn: async () => {
      const input = menuSaveSchema.safeParse({ name, items: nest(rows) });
      if (!input.success) throw new Error(input.error.issues[0]!.message);
      return (await api.menus.save(menu.id, input.data)).menu;
    },
    onSuccess: (saved) => {
      setDirty(false);
      setName(saved.name);
      setRows(flatten(saved.items));
      setTargets(saved.targets);
      client.setQueryData(menuKeys.detail(menu.id), saved);
      void client.invalidateQueries({ queryKey: menuKeys.list, exact: true });
      void client.invalidateQueries({ queryKey: menuKeys.preview(menu.id) });
      toast.success(t('Menu saved'));
    },
    onError: (error) => toast.error(errorMessage(error, t('The menu could not be saved'))),
  });

  const nameOf = (row: Row) => row.label || (row.targetId ? targets[row.targetId]?.title : '') || '(no label)';

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <Card>
        <CardHeader className="flex-row items-end justify-between gap-4 space-y-0">
          <div className="flex-1 space-y-1">
            <Label htmlFor="menu-name">{t('Menu name')}</Label>
            <Input id="menu-name" value={name} maxLength={100} onChange={(event) => { setName(event.target.value); setDirty(true); }} />
          </div>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>{t('Save menu')}</Button>
        </CardHeader>
        <CardContent>
          {rows.length === 0 && <p className="text-sm text-muted-foreground">{t('No entries yet. Add pages, links or headings.')}</p>}
          <ul className="space-y-1" aria-label={t('Entries of the menu')}>
            {rows.map((row) => {
              const target = row.targetId ? targets[row.targetId] : undefined;
              const points = row.type === 'page' || row.type === 'entry';
              const state = !points ? null : !target || target.status === 'missing' ? t('Deleted') : target.status === 'offline' ? t('Offline') : null;
              const expanded = open === row.key;
              const title = nameOf(row);
              const button = (direction: Shift, label: string, Icon: typeof ArrowUp) => (
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`${label}: ${title}`}
                  disabled={shift(rows, row.key, direction) === rows} onClick={() => change(shift(rows, row.key, direction))}>
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              );
              const marker = drop?.key === row.key
                ? { before: 'border-t-2 border-t-primary', inside: 'ring-2 ring-primary', after: 'border-b-2 border-b-primary' }[drop.place]
                : '';
              return (
                <li key={row.key} style={{ marginLeft: `${row.depth * 2}rem` }} className="rounded-md border bg-card">
                  <div
                    className={`flex flex-wrap items-center gap-2 p-2 ${marker}`}
                    draggable
                    onDragStart={(event) => { setDragged(row.key); event.dataTransfer.setData('text/plain', row.key); }}
                    onDragEnd={() => { setDragged(null); setDrop(null); }}
                    onDragOver={(event) => {
                      if (!dragged) return;
                      event.preventDefault();
                      setDrop({ key: row.key, place: placeOf(event) });
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (dragged) {
                        const next = move(rows, dragged, row.key, placeOf(event));
                        if (next !== rows) change(next);
                      }
                      setDragged(null);
                      setDrop(null);
                    }}
                  >
                    <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
                    <Badge variant="outline">{TYPE_LABELS[row.type]}</Badge>
                    {state && <Badge variant="destructive" title={t('It is not shown on the website, nor what is below it')}>{state}</Badge>}
                    {button('up', t('Move up'), ArrowUp)}
                    {button('down', t('Move down'), ArrowDown)}
                    {button('out', t('Move out a level'), ArrowLeft)}
                    {button('in', t('Move in a level'), ArrowRight)}
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('Edit: {{title}}', { title: title })} aria-expanded={expanded}
                      onClick={() => setOpen(expanded ? null : row.key)}>
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t('Remove: {{title}}', { title: title })} onClick={() => change(remove(rows, row.key))}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  {expanded && <ItemFields row={row} target={target} update={(values) => update(row.key, values)} />}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
      <AddEntries
        onTarget={(target) => {
          setTargets((current) => ({ ...current, [target.id]: target }));
          add(blank({ type: target.type, targetId: target.id }));
        }}
        onLink={(label, url) => add(blank({ type: 'url', label, url }))}
        onHeading={(label) => add(blank({ type: 'heading', label }))}
      />
    </div>
  );
}

function ItemFields({ row, target, update }: { row: Row; target?: Target; update: (values: Partial<Row>) => void }) {
  const id = (name: string) => `${row.key}-${name}`;
  const text = (name: 'label' | 'url' | 'cssClass', label: string, placeholder = '') => (
    <div className="space-y-1">
      <Label htmlFor={id(name)}>{label}</Label>
      <Input id={id(name)} value={row[name]} placeholder={placeholder} onChange={(event) => update({ [name]: event.target.value })} />
    </div>
  );
  const rules = (row.conditions ?? createDefaultVisibilityRules()) as VisibilityRules;
  return (
    <div className="space-y-3 border-t p-3">
      {text('label', t('Label'), target ? `Title of the page: ${target.title}` : '')}
      {row.type === 'url' && text('url', t('Address'), '/contact or https://example.com')}
      {target?.path && <p className="text-xs text-muted-foreground">{t('Points to {{path}}', { path: target.path })}</p>}
      {row.type !== 'heading' && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={row.newTab} onChange={(event) => update({ newTab: event.target.checked })} />
          {t('Open in a new tab')}
        </label>
      )}
      {text('cssClass', 'CSS class')}
      <VisibilityRulesEditor subject="entry" visibilityRules={rules} updateRules={(updater) => update({ conditions: updater(rules) })} />
    </div>
  );
}

function AddEntries({ onTarget, onLink, onHeading }: {
  onTarget: (target: Target) => void;
  onLink: (label: string, url: string) => void;
  onHeading: (label: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [link, setLink] = useState({ label: '', url: '' });
  const [heading, setHeading] = useState('');
  const found = useQuery({
    queryKey: ['menu-targets', search],
    queryFn: async () => (await api.menus.targets(search)).targets,
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">{t('Pages and content')}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Input type="search" aria-label={t('Search pages and content')} placeholder={t('Search…')} value={search} maxLength={100}
            onChange={(event) => setSearch(event.target.value)} />
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {(found.data ?? []).map((target) => (
              <li key={target.id}>
                <Button variant="ghost" size="sm" className="w-full justify-between gap-2" onClick={() => onTarget(target)}>
                  <span className="truncate">{t('Add {{title}}', { title: target.title })}</span>
                  <span className="text-xs text-muted-foreground">{target.kind}{target.status === 'offline' ? t(', offline') : ''}</span>
                </Button>
              </li>
            ))}
          </ul>
          {found.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('Nothing found')}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('Own link')}</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            onLink(link.label.trim(), link.url.trim());
            setLink({ label: '', url: '' });
          }}>
            <Input aria-label={t('Link label')} placeholder={t('Label')} required value={link.label}
              onChange={(event) => setLink({ ...link, label: event.target.value })} />
            <Input aria-label={t('Link address')} placeholder="https://example.com" required value={link.url}
              onChange={(event) => setLink({ ...link, url: event.target.value })} />
            <Button type="submit" variant="outline" size="sm">{t('Add link')}</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">{t('Heading')}</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-2" onSubmit={(event) => {
            event.preventDefault();
            onHeading(heading.trim());
            setHeading('');
          }}>
            <Input aria-label={t('Heading text')} placeholder={t('Text')} required value={heading} onChange={(event) => setHeading(event.target.value)} />
            <Button type="submit" variant="outline" size="sm">{t('Add heading')}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
