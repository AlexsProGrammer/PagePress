// One script: the code in full size, its settings on the right, its errors and its history

import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { scriptInputSchema, type Script, type ScriptInput } from '@pagepress/types';
import { useContentTypes } from '@/api/entries';
import { api } from '@/api';
import { scriptsApi } from '@/api/scripts';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { FormSkeleton } from '@/components/admin/Skeleton';
import { CodeEditor } from '@/components/builder/editor/CodeEditor';
import { HistoryDialog } from '@/components/scripts/HistoryDialog';
import { CONSENT_LABELS, LANGUAGES, LOADING_LABELS, LOGIN_LABELS, POSITION_LABELS, SCOPE_LABELS, TYPE_LABELS } from '@/components/scripts/labels';
import { SCRIPT_TEMPLATES } from '@/components/scripts/templates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { reloadAfterRestart } from '@/plugins/restart';
import { useAuthStore } from '@/stores/auth';
import { t as translate, dateLocale } from '@/i18n';

const EMPTY = SCRIPT_TEMPLATES[0]!.input;

const inputOf = (script: Script): ScriptInput => scriptInputSchema.parse(
  Object.fromEntries(Object.keys(EMPTY).map((key) => [key, script[key as keyof ScriptInput]])),
);

export function ScriptEditorPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const [params] = useSearchParams();
  const found = useQuery({ queryKey: ['scripts', id], queryFn: () => scriptsApi.get(id), enabled: !isNew, staleTime: 0, gcTime: 0 });

  if (found.error) return <ErrorState message={errorMessage(found.error, translate('The script could not be loaded'))} onRetry={() => void found.refetch()} />;
  if (!isNew && !found.data) return <FormSkeleton />;

  const template = SCRIPT_TEMPLATES.find((t) => t.id === params.get('template')) ?? SCRIPT_TEMPLATES[0]!;
  // The key starts the form anew for another script or template
  return <Editor key={isNew ? template.id : id} id={id} initial={found.data ? inputOf(found.data.script) : template.input} />;
}

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: Partial<Record<T, string>>;
  onChange: (value: T) => void;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      <select
        className="h-9 w-full rounded-md border bg-background px-2"
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {(Object.entries(options) as Array<[T, string]>).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}

function Checklist({ label, items, selected, onChange }: {
  label: string;
  items: Array<{ id: string; title: string }>;
  selected: string[];
  onChange: (ids: string[]) => void;
}): ReactNode {
  return (
    <fieldset className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2 text-sm">
      <legend className="px-1 font-medium">{label}</legend>
      {items.length === 0 && <p className="text-muted-foreground">{translate('Nothing to choose.')}</p>}
      {items.map((item) => (
        <label key={item.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selected.includes(item.id)}
            onChange={(event) => onChange(event.target.checked ? [...selected, item.id] : selected.filter((x) => x !== item.id))}
          />
          {item.title}
        </label>
      ))}
    </fieldset>
  );
}

function Editor({ id, initial }: { id: string; initial: ScriptInput }) {
  const isNew = id === 'new';
  const navigate = useNavigate();
  const client = useQueryClient();
  const [, setParams] = useSearchParams();
  const superAdmin = useAuthStore((state) => state.user?.role === 'super_admin');
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [goTo, setGoTo] = useState<string | null>(null);
  const dirty = JSON.stringify(value) !== JSON.stringify(saved);
  const set = (change: Partial<ScriptInput>) => setValue((current) => ({ ...current, ...change }));
  const conditions = (change: Partial<ScriptInput['conditions']>) => set({ conditions: { ...value.conditions, ...change } });
  useUnsavedChanges(dirty && !goTo);
  // Leaving only after the last render, in which nothing is unsaved any more
  useEffect(() => { if (goTo) void navigate(goTo, { replace: true }); }, [goTo, navigate]);

  const list = useQuery({ queryKey: ['scripts'], queryFn: scriptsApi.list });
  const details = useQuery({ queryKey: ['scripts', id], queryFn: () => scriptsApi.get(id), enabled: !isNew });
  const pages = useQuery({
    queryKey: ['scripts', 'pages'],
    queryFn: () => api.pages.list({ limit: 100 }),
    enabled: value.conditions.scope === 'pages',
  });
  const templates = useQuery({
    queryKey: ['scripts', 'templates'],
    queryFn: () => api.templates.list({ limit: 100 }),
    enabled: value.conditions.scope === 'templates',
  });

  const contentTypes = useContentTypes();

  const server = value.type === 'server';
  const serverChoice = server || (superAdmin && list.data?.serverAllowed);
  const testing = list.data?.testing.includes(id) ?? false;
  const locked = server && !(superAdmin && list.data?.serverAllowed);

  const save = async () => {
    const parsed = scriptInputSchema.safeParse(value);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? translate('The script is not valid'));
      return;
    }
    setBusy(true);
    try {
      const result = isNew ? await scriptsApi.create(parsed.data) : await scriptsApi.update(id, parsed.data);
      setSaved(value);
      await client.invalidateQueries({ queryKey: ['scripts'] });
      toast.success(result.restarting ? translate('Saved. The server restarts to load the script') : translate('Script saved'));
      if (result.restarting) await reloadAfterRestart();
      else if (isNew) setGoTo(`/scripts/${result.id}`);
    } catch (error) {
      toast.error(errorMessage(error, translate('The script could not be saved')));
    } finally {
      setBusy(false);
    }
  };

  const act = async (action: () => Promise<unknown>, fallback: string) => {
    try {
      await action();
    } catch (error) {
      toast.error(errorMessage(error, fallback));
    }
    await client.invalidateQueries({ queryKey: ['scripts'] });
  };

  return (
    <div className="space-y-4">
      <PageHeader title={isNew ? translate('New script') : saved.name} description={dirty ? translate('Unsaved changes') : undefined}>
        <Button variant="outline" onClick={() => void navigate('/scripts')}>{translate('Back')}</Button>
        {!isNew && !server && !saved.enabled && (
          <Button variant="outline" onClick={() => void act(() => scriptsApi.test(id, !testing), translate('The test could not be changed'))}>
            {testing ? translate('Stop testing') : translate('Test only for me')}
          </Button>
        )}
        {!isNew && <Button variant="outline" onClick={() => setHistory(true)}>{translate('History')}</Button>}
        {!isNew && <Button variant="outline" onClick={() => setRemoving(true)}>{translate('Delete')}</Button>}
        <Button loading={busy} disabled={locked || (!dirty && !isNew)} onClick={() => void save()}>{translate('Save')}</Button>
      </PageHeader>

      {locked && <p className="rounded-md border p-3 text-sm">{translate('Server scripts can be changed by super admins, with ALLOW_SERVER_SCRIPTS=true.')}</p>}
      {server && !locked && (
        <p className="rounded-md border border-destructive p-3 text-sm">
          {translate('This code runs inside the server with full rights. It is the body of')}{' '}<code>setup(pp)</code>{translate(', as in a plugin.')}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-4">
          <div className="h-[65vh]">
            <CodeEditor
              value={value.code}
              onChange={(code) => set({ code })}
              language={LANGUAGES[value.type]}
              height="100%"
              readOnly={locked}
              label={translate('Code')}
            />
          </div>
          {!!details.data?.errors.length && (
            <section aria-label={translate('Errors')} className="space-y-1 rounded-md border p-3 text-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{translate('Errors')}</h2>
                <Button variant="ghost" size="sm" onClick={() => void act(() => scriptsApi.clearErrors(id), translate('The errors could not be cleared'))}>{translate('Clear')}</Button>
              </div>
              <ul className="space-y-1">
                {details.data.errors.map((error) => (
                  <li key={error.id} className="text-destructive">
                    {error.message}
                    {error.line ? translate(', line {{line}}', { line: error.line }) : ''}
                    {error.page ? translate(', on {{page}}', { page: error.page }) : ''}
                    <span className="text-muted-foreground"> ({new Date(error.createdAt).toLocaleString(dateLocale)})</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside aria-label={translate('Settings of the script')} className="space-y-4">
          {isNew && (
            <Choice
              label={translate('Template')}
              value={SCRIPT_TEMPLATES.find((t) => t.input === initial)?.id ?? 'empty'}
              options={Object.fromEntries(SCRIPT_TEMPLATES.map((t) => [t.id, t.label]))}
              onChange={(template) => setParams({ template })}
            />
          )}
          <div className="space-y-1">
            <Label htmlFor="script-name">{translate('Name')}</Label>
            <Input id="script-name" value={value.name} onChange={(event) => set({ name: event.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="script-description">{translate('Description')}</Label>
            <Input id="script-description" value={value.description} onChange={(event) => set({ description: event.target.value })} />
          </div>
          <div className="flex items-center gap-2">
            <Switch id="script-enabled" checked={value.enabled} onCheckedChange={(enabled) => set({ enabled })} disabled={locked} />
            <Label htmlFor="script-enabled">{translate('Enabled')}</Label>
          </div>
          <Choice
            label={translate('Type')}
            value={value.type}
            options={{ js: TYPE_LABELS.js, css: TYPE_LABELS.css, html: TYPE_LABELS.html, ...(serverChoice ? { server: TYPE_LABELS.server } : {}) }}
            onChange={(type) => set({ type, ...(type === 'js' || type === 'css' ? {} : { src: '' }) })}
          />
          {!server && (
            <>
              {(value.type === 'js' || value.type === 'css') && (
                <div className="space-y-1">
                  <Label htmlFor="script-src">{translate('External address (instead of the code)')}</Label>
                  <Input id="script-src" value={value.src} placeholder="https://" onChange={(event) => set({ src: event.target.value })} />
                </div>
              )}
              <Choice label={translate('Position')} value={value.position} options={POSITION_LABELS} onChange={(position) => set({ position })} />
              {value.type === 'js' && <Choice label={translate('Loading')} value={value.loading} options={LOADING_LABELS} onChange={(loading) => set({ loading })} />}
              <Choice
                label={translate('Consent')}
                value={value.consentCategory ?? 'none'}
                options={{ none: translate('No category'), ...CONSENT_LABELS }}
                onChange={(category) => set({ consentCategory: category === 'none' ? null : category })}
              />
              <Choice label={translate('Runs on')} value={value.conditions.scope} options={SCOPE_LABELS} onChange={(scope) => conditions({ scope })} />
              {value.conditions.scope === 'pages' && (
                <Checklist label={translate('Pages')} items={pages.data?.pages ?? []} selected={value.conditions.pages} onChange={(ids) => conditions({ pages: ids })} />
              )}
              {value.conditions.scope === 'templates' && (
                <Checklist label={translate('Templates')} items={templates.data?.templates ?? []} selected={value.conditions.templates} onChange={(ids) => conditions({ templates: ids })} />
              )}
              {value.conditions.scope === 'types' && (
                <Checklist
                  label={translate('Content types')}
                  items={[{ id: 'page', title: translate('Pages') }, ...(contentTypes.data ?? []).map((type) => ({ id: type.slug, title: type.name }))]}
                  selected={value.conditions.types}
                  onChange={(types) => conditions({ types })}
                />
              )}
              <Choice label={translate('Visitors')} value={value.conditions.login} options={LOGIN_LABELS} onChange={(login) => conditions({ login })} />
            </>
          )}
        </aside>
      </div>

      {history && <HistoryDialog id={id} current={value} onClose={() => setHistory(false)} onUse={(data) => setValue(scriptInputSchema.parse(data))} />}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={translate('Delete {{name}}?', { name: saved.name })}
        description={translate('The script and its history are deleted. This cannot be undone.')}
        confirmLabel={translate('Delete')}
        onConfirm={() => void act(async () => {
          const result = await scriptsApi.remove(id);
          if (result.restarting) await reloadAfterRestart();
          else setGoTo('/scripts');
        }, translate('The script could not be deleted'))}
      />
    </div>
  );
}
