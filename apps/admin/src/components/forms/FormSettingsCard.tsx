// Turnstile and how long messages are kept

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import type { FormSettingsView } from '@pagepress/types';
import { api } from '@/api';
import { formKeys } from '@/api/forms';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useCan } from '@/hooks/useCan';
import { errorMessage } from '@/lib/format';
import { t } from '@/i18n';

const days = z.string().regex(/^\d{1,4}$/, t('Enter a number of days'))
  .refine((value) => Number(value) <= 3650, t('At most 3650 days'));
const schema = z.object({
  turnstileSiteKey: z.string().max(100).regex(/^[\w.-]*$/, t('This is not a site key')),
  turnstileSecret: z.string().max(200),
  retentionDays: days,
  spamDays: days,
});
type Values = z.infer<typeof schema>;

const FIELDS: Array<{ name: keyof Values; label: string; description?: string; type?: string }> = [
  { name: 'retentionDays', label: t('Delete messages after (days)'), description: t('0 keeps them') },
  { name: 'spamDays', label: t('Delete spam after (days)'), description: t('0 keeps it') },
  { name: 'turnstileSiteKey', label: t('Turnstile site key'), description: t('Optional. Visitors then contact Cloudflare on pages with such a form') },
  { name: 'turnstileSecret', label: t('Turnstile secret key'), type: 'password' },
];

function SettingsForm({ settings }: { settings: FormSettingsView }) {
  const canSave = useCan('settings.update');
  const client = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    values: {
      turnstileSiteKey: settings.turnstileSiteKey,
      turnstileSecret: '',
      retentionDays: String(settings.retentionDays),
      spamDays: String(settings.spamDays),
    },
  });
  const save = useMutation({
    mutationFn: ({ turnstileSecret, turnstileSiteKey, retentionDays, spamDays }: Values) => api.forms.saveSettings({
      turnstileSiteKey,
      retentionDays: Number(retentionDays),
      spamDays: Number(spamDays),
      // Left empty, the stored secret stays. Without a site key it is removed
      ...(turnstileSecret ? { turnstileSecret } : turnstileSiteKey ? {} : { turnstileSecret: '' }),
    }),
    onSuccess: async () => {
      toast.success(t('Settings saved'));
      await client.invalidateQueries({ queryKey: formKeys.settings });
    },
    onError: (error) => toast.error(errorMessage(error, t('That did not work'))),
  });

  return (
    <Form {...form}>
      <form className="grid max-w-2xl gap-4 sm:grid-cols-2" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
        {FIELDS.map(({ name, label, description, type }) => (
          <FormField key={name} control={form.control} name={name} render={({ field }) => (
            <FormItem>
              <FormLabel>{label}</FormLabel>
              <FormControl>
                <Input {...field} type={type ?? 'text'} autoComplete="off" disabled={!canSave}
                  placeholder={name === 'turnstileSecret' && settings.hasTurnstileSecret ? t('Stored') : undefined} />
              </FormControl>
              {description && <FormDescription>{description}</FormDescription>}
              <FormMessage />
            </FormItem>
          )} />
        ))}
        {canSave && <Button type="submit" className="w-fit" loading={save.isPending}>{t('Save settings')}</Button>}
      </form>
    </Form>
  );
}

export function FormSettingsCard() {
  const query = useQuery({ queryKey: formKeys.settings, queryFn: async () => (await api.forms.settings()).settings });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Settings of all forms')}</CardTitle>
        <CardDescription>{t('Spam protection and how long messages are kept')}</CardDescription>
      </CardHeader>
      <CardContent>{query.data && <SettingsForm settings={query.data} />}</CardContent>
    </Card>
  );
}
