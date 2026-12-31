// The settings of one plugin: its own page when it brings one, else a form made from its schema

import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Control, Props } from '@pagepress/blocks';
import { pluginsApi, type SettingsControl } from '@/api/plugins';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { SaveBar } from '@/components/admin/SaveBar';
import { FormSkeleton } from '@/components/admin/Skeleton';
import { ControlInput } from '@/components/builder/controls/ControlRenderer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessage } from '@/lib/format';
import { PluginBoundary } from '@/plugins/PluginBoundary';
import { usePluginStore } from '@/plugins/store';
import { t } from '@/i18n';

export function PluginSettingsPage() {
  const { id = '' } = useParams<{ id: string }>();
  const ready = usePluginStore((state) => state.ready);
  const own = usePluginStore((state) => state.settingsPages).find((page) => page.pluginId === id);
  const Own = own?.component;

  return (
    <div className="space-y-6">
      <PageHeader title={t('Settings: {{value}}', { value: own?.pluginName ?? id })}>
        <Button asChild variant="outline"><Link to="/plugins">{t('Back to plugins')}</Link></Button>
      </PageHeader>
      {!ready ? <FormSkeleton /> : own && Own ? (
        <PluginBoundary pluginId={own.pluginId} pluginName={own.pluginName}><Own /></PluginBoundary>
      ) : <SchemaForm key={id} id={id} />}
    </div>
  );
}

function SchemaForm({ id }: { id: string }) {
  const query = useQuery({ queryKey: ['plugins', id, 'settings'], queryFn: () => pluginsApi.settings(id), gcTime: 0 });
  const [changes, setChanges] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);

  if (query.isPending) return <FormSkeleton />;
  if (query.error) return <ErrorState message={errorMessage(query.error, t('The settings could not be loaded'))} />;

  const { settings, controls } = query.data;
  const values: Props = { ...settings, ...changes };
  const dirty = Object.keys(changes).length > 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await pluginsApi.saveSettings(id, changes);
      await query.refetch();
      setChanges({});
      toast.success(t('Saved'));
    } catch (error) {
      toast.error(errorMessage(error, t('The settings could not be saved')));
    } finally {
      setSaving(false);
    }
  };

  if (Object.keys(controls).length === 0) return <p className="text-muted-foreground">{t('This plugin has no settings.')}</p>;
  return (
    <form className="max-w-2xl space-y-5" onSubmit={(event) => void save(event)}>
      {Object.entries(controls).map(([name, control]) => (
        <Field key={name} name={name} control={control} values={values}
          set={(value) => setChanges((current) => ({ ...current, [name]: value }))} />
      ))}
      <SaveBar dirty={dirty} saving={saving} onDiscard={() => setChanges({})} />
    </form>
  );
}

function Field({ name, control, values, set }: {
  name: string;
  control: SettingsControl;
  values: Props;
  set: (value: unknown) => void;
}) {
  const id = `setting-${name}`;
  const value = values[name];
  // A number without both limits has no slider, so it is typed
  const plainNumber = control.type === 'number' && (control.min === undefined || control.max === undefined);

  return (
    <div className="space-y-2">
      {control.type !== 'switch' && (
        <Label htmlFor={id}>{control.label}{control.type === 'number' && !plainNumber && ` (${String(value ?? 0)})`}</Label>
      )}
      {plainNumber ? (
        <Input id={id} type="number" step={control.step} value={value === undefined ? '' : String(value)}
          onChange={(event) => set(event.target.value === '' ? undefined : Number(event.target.value))} />
      ) : (
        <ControlInput field={{
          id, name, value, set,
          control: control as Control,
          props: values,
          setProp: (change) => {
            const next = { ...values };
            change(next);
            set(next[name]);
          },
        }} />
      )}
      {control.hint && <p className="text-xs text-muted-foreground">{control.hint}</p>}
    </div>
  );
}
