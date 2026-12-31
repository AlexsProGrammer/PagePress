// PagePress v0.0.37 - 2026-12-30
// Site settings management page. The System tab is in ServerInfo and SystemPanel

import { PageHeader } from '@/components/admin/PageHeader';
import { ErrorState } from '@/components/admin/ErrorState';
import { errorMessage } from '@/lib/format';
import { SaveBar } from '@/components/admin/SaveBar';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { FormSkeleton } from '@/components/admin/Skeleton';
import { SITE_NAME_KEY } from '@/app/useSiteName';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useForm, type FieldErrors, type FieldPath, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  DEFAULT_SETTINGS, MEDIA_KINDS, SETTINGS_GROUPS, SOCIAL_LABELS, SOCIAL_NETWORKS, updateSettingsSchema,
  type SettingsGroup, type SettingsKey, type SettingsUpdate, type SiteSettings,
} from '@pagepress/types';
import { api, ApiError, type Page } from '@/api';
import { KIND_PLURALS } from '@/components/media/format';
import { useAuthStore } from '@/stores/auth';
import { Link } from 'react-router-dom';
import { useCan } from '@/hooks/useCan';
import { ImageSettingField } from '@/components/settings/ImageSettingField';
import { ServerInfo } from '@/components/settings/ServerInfo';
import { SystemPanel } from '@/components/settings/SystemPanel';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { toast } from 'sonner';
import { t } from '@/i18n';

/** Only what was changed is validated and sent, so an old value elsewhere blocks nothing */
function changedSettings(values: SiteSettings, saved: SiteSettings): SettingsUpdate {
  return Object.fromEntries(
    Object.entries(values).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(saved[key as SettingsKey])),
  ) as SettingsUpdate;
}

/** The published pages, which can be the homepage */
async function listPublishedPages(): Promise<Page[]> {
  const all: Page[] = [];
  for (let page = 1; ; page++) {
    const response = await api.pages.list({ type: 'page', published: true, limit: 100, page });
    all.push(...response.pages);
    if (page >= response.pagination.totalPages) return all;
  }
}

const TABS: Record<SettingsGroup, string> = {
  general: t('General'),
  branding: t('Branding'),
  seo: 'SEO',
  media: t('Media'),
  social: t('Social'),
  consent: t('Consent'),
  code: t('Code'),
};

const codes = (text: string) => text.split(/[\s,;]+/).filter(Boolean);

/** A list of language codes as text. What is typed stays as typed, so that a comma can follow */
function LanguagesInput({ value, onChange, ref, ...input }: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & { value: string[]; onChange: (value: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  // Loaded or reset from outside
  const shown = codes(text).join() === value.join() ? text : value.join(', ');
  return <Input {...input} ref={ref} value={shown} placeholder={'en, fr'} onChange={(e) => { setText(e.target.value); onChange(codes(e.target.value)); }} />;
}

export function Settings() {
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === 'super_admin';
  const canUpdate = useCan('settings.update');
  const canWriteCode = useCan('code.write');
  const canPublish = useCan('pages.publish');

  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();
  // A tab can be named in the address, as the command palette does. Switching tabs is state of its own,
  // so that a field with an error is there right away to take the focus
  const wantedTab = useSearchParams()[0].get('tab');
  const [tab, setTab] = useState<string>(wantedTab ?? 'general');
  const [shownWanted, setShownWanted] = useState(wantedTab);
  if (shownWanted !== wantedTab) {
    setShownWanted(wantedTab);
    if (wantedTab) setTab(wantedTab);
  }
  /** What the server has */
  const saved = useRef<SiteSettings>(DEFAULT_SETTINGS);
  // The values handed to handleSave are only the changed ones
  const resolver = useCallback<Resolver<SiteSettings>>(
    (values, context, options) => (zodResolver(updateSettingsSchema) as unknown as Resolver<SiteSettings>)(
      changedSettings(values, saved.current) as SiteSettings, context, options,
    ),
    [],
  );
  const form = useForm<SiteSettings>({
    resolver,
    defaultValues: DEFAULT_SETTINGS,
    // The field may be on another tab, so it is focused after switching
    shouldFocusError: false,
  });

  const show = useCallback((settings: SiteSettings) => {
    saved.current = settings;
    form.reset(settings);
  }, [form]);

  // Always read anew, so that the form never starts with old values
  const query = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get(), gcTime: 0, refetchOnWindowFocus: false });
  // Without pages.read there is nothing to choose from
  const homepages: Page[] = useQuery({ queryKey: ['pages', 'published'], queryFn: () => listPublishedPages().catch(() => []) }).data ?? [];
  const loadError = query.error ? errorMessage(query.error, t('Failed to load settings')) : null;

  // Put the stored values into the form, once they are there
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!query.data) return;
    show(query.data.settings);
    setShown(true);
  }, [query.data, show]);
  const loading = query.isPending || (!!query.data && !shown);

  /** Open the tab of the first field with an error */
  const showFirstError = (errors: FieldErrors<SiteSettings>) => {
    for (const group of Object.keys(SETTINGS_GROUPS) as SettingsGroup[]) {
      const key = SETTINGS_GROUPS[group].find((name) => errors[name]);
      if (!key) continue;
      const network = SOCIAL_NETWORKS.find((name) => errors.socialLinks?.[name]);
      const field = (key === 'socialLinks' && network ? `socialLinks.${network}` : key) as FieldPath<SiteSettings>;
      setTab(group);
      setTimeout(() => form.setFocus(field));
      return;
    }
  };

  const handleSave = async (changes: SettingsUpdate) => {
    try {
      setSaving(true);

      show((await api.settings.update(changes)).settings);
      void queryClient.invalidateQueries({ queryKey: SITE_NAME_KEY });
      void queryClient.invalidateQueries({ queryKey: ['languages'] });
      toast.success(t('Settings saved'));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('Failed to save settings');
      toast.error(message);

      const details = err instanceof ApiError ? err.data?.details as Record<string, string[]> | undefined : undefined;
      const errors: FieldErrors<SiteSettings> = {};
      for (const [key, messages] of Object.entries(details ?? {})) {
        const name = key as SettingsKey;
        form.setError(name, { message: messages[0] });
        Object.assign(errors, { [name]: { message: messages[0] } });
      }
      showFirstError(errors);
    } finally {
      setSaving(false);
    }
  };

  useUnsavedChanges(canUpdate && form.formState.isDirty);

  if (loading) return <FormSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader title={t('Settings')} description={t('Configure your website settings and preferences')} />

      {/* A failed save is told by the toast and at the fields */}
      {loadError && <ErrorState message={loadError} onRetry={() => void query.refetch()} />}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSave, showFirstError)} noValidate>
          <Tabs value={tab} onValueChange={setTab} className="space-y-6">
            <TabsList className="h-auto flex-wrap justify-start">
              {Object.entries(TABS).map(([value, label]) => (
                <TabsTrigger key={value} value={value}>{label}</TabsTrigger>
              ))}
              <TabsTrigger value="system">{t('System')}</TabsTrigger>
            </TabsList>

            {/* Read-only without settings.update; the tab buttons stay usable */}
            <fieldset disabled={!canUpdate} className="space-y-6">
            <TabsContent value="general">
              <Card>
                <CardHeader>
                  <CardTitle>{t('General')}</CardTitle>
                  <CardDescription>{t('Basic information about your website')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="siteTitle"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Site Title')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('My Awesome Website')} {...field} />
                        </FormControl>
                        <FormDescription>{t('The name of your website')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="siteDescription"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Site Description')}</FormLabel>
                        <FormControl>
                          <Textarea placeholder="" {...field} />
                        </FormControl>
                        <FormDescription>{t('Used in search results and social shares, for pages without their own')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="siteUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Site URL')}</FormLabel>
                        <FormControl>
                          <Input placeholder="https://example.com" {...field} />
                        </FormControl>
                        <FormDescription>{t('The full address of your website, for canonical links and the sitemap')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="language"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Language')}</FormLabel>
                        <FormControl>
                          <Input placeholder="en" {...field} />
                        </FormControl>
                        <FormDescription>{t('The language of your content, such as en or de-AT')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="languages"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('More languages')}</FormLabel>
                        <FormControl>
                          <LanguagesInput {...field} />
                        </FormControl>
                        <FormDescription>{t('Codes separated by commas, such as en or fr. Their addresses get a prefix, such as /en. Empty for one language')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="missingTranslation"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Missing translation')}</FormLabel>
                        <FormControl>
                          <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" {...field}>
                            <option value="hide">{t('Hide the page in this language')}</option>
                            <option value="fallback">{t('Show the page of the main language')}</option>
                          </select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="timezone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Time Zone')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('Europe/Vienna')} {...field} />
                        </FormControl>
                        <FormDescription>{t('For scheduled pages and the daily backup')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="backupKeep"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Daily backups to keep')}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={0}
                            max={365}
                            step={1}
                            value={Number.isNaN(field.value) ? '' : field.value}
                            onChange={(e) => field.onChange(e.target.valueAsNumber)}
                          />
                        </FormControl>
                        <FormDescription>{t('A backup is made every night. 0 switches it off. Backups you made yourself are never deleted')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="homepageId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Homepage')}</FormLabel>
                        <Select
                          value={field.value}
                          // Radix reports "" while the list is still loading
                          onValueChange={(value) => value && field.onChange(value)}
                          disabled={!canUpdate || !canPublish}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder={t('Choose a page')} />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value && !homepages.some((page) => page.id === field.value) && (
                              <SelectItem value={field.value}>{t('Current homepage')}</SelectItem>
                            )}
                            {homepages.map((page) => (
                              <SelectItem key={page.id} value={page.id}>{page.title}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription>{t('The published page visitors see first')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="branding">
              <Card>
                <CardHeader>
                  <CardTitle>{t('Branding')}</CardTitle>
                  <CardDescription>{t('Images that stand for your website')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="logoUrl"
                    render={({ field }) => (
                      <ImageSettingField
                        label={t('Logo')}
                        description={t('Available as dynamic data, for example in the header template')}
                        field={field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="faviconUrl"
                    render={({ field }) => (
                      <ImageSettingField
                        label={t('Favicon')}
                        description={t('The icon in the browser tab, square and at least 32 pixels')}
                        field={field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="socialImageUrl"
                    render={({ field }) => (
                      <ImageSettingField
                        label={t('Social Image')}
                        description={t('Shown when a page without its own image is shared. Needs the Site URL')}
                        field={field}
                      />
                    )}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="seo">
              <Card>
                <CardHeader>
                  <CardTitle>{t('SEO')}</CardTitle>
                  <CardDescription>{t('How search engines see your website')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="titleTemplate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Title Template')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('%page% | %site%')} {...field} />
                        </FormControl>
                        <FormDescription>{t('The browser title. %page% is the page title, %site% the site title')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="blogBasePath"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Blog Address')}</FormLabel>
                        <FormControl>
                          <Input placeholder="/blog" disabled={!canUpdate} {...field} />
                        </FormControl>
                        <FormDescription>
                          {t('Where posts live: a post called "hello" is at this address followed by /hello. Changing it moves every post and redirects the old addresses')}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="allowIndexing"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between gap-4 space-y-0">
                        <div className="space-y-1">
                          <FormLabel>{t('Allow search engines')}</FormLabel>
                          <FormDescription>{t('When off, every page asks not to be listed')}</FormDescription>
                        </div>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} disabled={!canUpdate} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="media">
              <Card>
                <CardHeader>
                  <CardTitle>{t('Media')}</CardTitle>
                  <CardDescription>{t('Limits for the files that are uploaded to the media library')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="mediaMaxUploadMb"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Largest file (MB)')}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min={1}
                            max={100}
                            step={1}
                            value={Number.isNaN(field.value) ? '' : field.value}
                            onChange={(e) => field.onChange(e.target.valueAsNumber)}
                          />
                        </FormControl>
                        <FormDescription>{t('Larger files are refused on upload. At most 100 MB')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="mediaAllowedKinds"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Kinds of file')}</FormLabel>
                        <div className="space-y-2">
                          {MEDIA_KINDS.map((kind) => (
                            <div key={kind} className="flex items-center justify-between gap-4">
                              <span>{KIND_PLURALS[kind]}</span>
                              <Switch
                                aria-label={t('Allow {{value}}', { value: KIND_PLURALS[kind] })}
                                checked={field.value.includes(kind)}
                                disabled={!canUpdate}
                                onCheckedChange={(on) => field.onChange(
                                  on
                                    ? MEDIA_KINDS.filter((item) => item === kind || field.value.includes(item))
                                    : field.value.filter((item) => item !== kind),
                                )}
                              />
                            </div>
                          ))}
                        </div>
                        <FormDescription>{t('Files of a kind that is switched off are refused. At least one must stay on')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="social">
              <Card>
                <CardHeader>
                  <CardTitle>{t('Social Media')}</CardTitle>
                  <CardDescription>{t('Links to your profiles, available as dynamic data')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {SOCIAL_NETWORKS.map((network) => (
                    <FormField
                      key={network}
                      control={form.control}
                      name={`socialLinks.${network}`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{SOCIAL_LABELS[network]}</FormLabel>
                          <FormControl>
                            <Input placeholder="https://" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ))}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="consent">
              <Card>
                <CardHeader>
                  <CardTitle>{t('Consent banner')}</CardTitle>
                  <CardDescription>
                    {t('Texts of the block "Consent banner". Scripts of the categories statistics and marketing run only after consent. This is a technical base, not legal advice.')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {([
                    ['consentTitle', t('Title')], ['consentText', t('Text')], ['consentAcceptLabel', t('Accept button')],
                    ['consentRejectLabel', t('Reject button')], ['consentSettingsLabel', t('Link to change the choice')],
                    ['consentPolicyUrl', t('Privacy policy address')],
                  ] as const).map(([name, label]) => (
                    <FormField
                      key={name}
                      control={form.control}
                      name={name}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{label}</FormLabel>
                          <FormControl>
                            {name === 'consentText' ? <Textarea {...field} rows={3} /> : <Input {...field} />}
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ))}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="code">
              <Card>
                <CardHeader>
                  <CardTitle>{t('Code')}</CardTitle>
                  <CardDescription>{t('Code that is put on every page')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {!canWriteCode && (
                    <p className="text-sm text-muted-foreground">
                      {t('Changing code needs the permission to write custom code.')}
                    </p>
                  )}
                  <FormField
                    control={form.control}
                    name="googleAnalyticsId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Google Analytics ID')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('G-XXXXXXXXXX')} {...field} readOnly={!canWriteCode} />
                        </FormControl>
                        <FormDescription>{t('Your Google Analytics 4 measurement ID')}</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <p className="text-sm text-muted-foreground">
                    {t('Other code of the site is managed in')}{' '}<Link to="/scripts" className="underline">{t('Scripts')}</Link>.
                  </p>
                </CardContent>
              </Card>
            </TabsContent>

            </fieldset>

            {/* The server for everybody who sees the settings, backups and resets for super admins */}
            <TabsContent value="system" className="space-y-6">
              <ServerInfo />
              {isSuperAdmin && <SystemPanel />}
            </TabsContent>
          </Tabs>

          <SaveBar dirty={canUpdate && form.formState.isDirty} saving={saving} label={t('Save Settings')} onDiscard={() => form.reset()} />
        </form>
      </Form>

    </div>
  );
}
