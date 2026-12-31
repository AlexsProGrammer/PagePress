// Registration, the login addresses and the extra fields of the profile

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { REGISTRATION_MODES, type MemberSettings, type ProfileField, type RegistrationMode } from '@pagepress/types';
import { api } from '@/api';
import { ErrorState } from '@/components/admin/ErrorState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';

const MODES: Record<RegistrationMode, string> = {
  closed: t('Closed: no new accounts'),
  invite: t('By invitation only'),
  approval: t('Anyone can ask, you approve'),
  open: t('Open: anyone with a confirmed email address'),
};

const SELECT = 'h-9 rounded-md border bg-background px-2 text-sm';

const keyFrom = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40);

export function MemberSettingsCard({ canManage }: { canManage: boolean }) {
  const query = useQuery({ queryKey: ['member-settings'], queryFn: () => api.members.settings() });
  if (query.error) return <ErrorState message={errorMessage(query.error, t('Failed to load the settings'))} onRetry={() => void query.refetch()} />;
  if (!query.data) return null;
  return <SettingsForm key={query.dataUpdatedAt} stored={query.data} canManage={canManage} />;
}

function SettingsForm({ stored, canManage }: { stored: MemberSettings; canManage: boolean }) {
  const client = useQueryClient();
  const [settings, setSettings] = useState(stored);
  useUnsavedChanges(JSON.stringify(settings) !== JSON.stringify(stored));
  const save = useMutation({
    mutationFn: () => api.members.saveSettings({
      ...settings,
      profileFields: settings.profileFields.map((field) => ({ ...field, key: field.key || keyFrom(field.label) })),
    }),
    onSuccess: () => {
      toast.success(t('Settings saved'));
      void client.invalidateQueries({ queryKey: ['member-settings'] });
    },
    onError: (error) => toast.error(errorMessage(error, t('Failed to save the settings'))),
  });
  const setField = (index: number, part: Partial<ProfileField>) => setSettings({
    ...settings, profileFields: settings.profileFields.map((field, i) => (i === index ? { ...field, ...part } : field)),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Accounts')}</CardTitle>
        <CardDescription>{t('Who can register, and where members log in. Email must be set up to confirm addresses.')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          <fieldset className="space-y-4" disabled={!canManage}>
            <div className="space-y-1">
              <Label htmlFor="registration">{t('Registration')}</Label>
              <select id="registration" className={`${SELECT} w-full`} value={settings.registration}
                onChange={(event) => setSettings({ ...settings, registration: event.target.value as RegistrationMode })}>
                {REGISTRATION_MODES.map((mode) => <option key={mode} value={mode}>{MODES[mode]}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="login-path">{t('Login page')}</Label>
              <Input id="login-path" value={settings.loginPath} onChange={(e) => setSettings({ ...settings, loginPath: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="after-login">{t('Page after logging in')}</Label>
              <Input id="after-login" value={settings.afterLoginPath} onChange={(e) => setSettings({ ...settings, afterLoginPath: e.target.value })} />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('Extra profile fields')}</legend>
              {settings.profileFields.map((field, index) => (
                <div key={field.id} className="flex flex-wrap items-center gap-2">
                  <Input aria-label={t('Field label')} className="w-48" value={field.label} maxLength={100} required onChange={(e) => setField(index, { label: e.target.value })} />
                  <select aria-label={t('Field type')} className={SELECT} value={field.type}
                    onChange={(e) => setField(index, { type: e.target.value as ProfileField['type'], options: undefined })}>
                    {['text', 'longtext', 'number', 'switch', 'date', 'select'].map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                  {field.type === 'select' && (
                    <Input aria-label={t('Choices, separated by commas')} placeholder={t('Choices, separated by commas')} className="w-56"
                      defaultValue={field.options?.map((option) => option.label).join(', ')}
                      onChange={(e) => setField(index, {
                        options: e.target.value.split(',').map((one) => one.trim()).filter(Boolean).map((one) => ({ value: one, label: one })),
                      })} />
                  )}
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={!!field.required} onChange={(e) => setField(index, { required: e.target.checked })} />{' '}{t('Required')}
                  </label>
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => setSettings({ ...settings, profileFields: settings.profileFields.filter((_, i) => i !== index) })}>
                    {t('Remove')}
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setSettings({
                ...settings,
                profileFields: [...settings.profileFields, { id: crypto.randomUUID(), key: '', type: 'text', label: '' }],
              })}>
                {t('Add profile field')}
              </Button>
            </fieldset>
          </fieldset>
          {canManage && <Button type="submit" loading={save.isPending}>{t('Save settings')}</Button>}
        </form>
      </CardContent>
    </Card>
  );
}
