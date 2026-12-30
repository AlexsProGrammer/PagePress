// PagePress v0.0.36 - 2026-12-30
// Site settings management page with super admin reset controls

import { useState, useEffect, useCallback, useRef } from 'react';
import { useForm, type FieldErrors, type FieldPath, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  DEFAULT_SETTINGS, MEDIA_KINDS, SETTINGS_GROUPS, SOCIAL_LABELS, SOCIAL_NETWORKS, updateSettingsSchema,
  type SettingsGroup, type SettingsKey, type SettingsUpdate, type SiteSettings,
} from '@pagepress/types';
import { api, ApiError, type Page } from '@/lib/api';
import { KIND_PLURALS } from '@/components/media/format';
import { useAuthStore } from '@/stores/auth';
import { useCan } from '@/hooks/useCan';
import { ImageSettingField } from '@/components/settings/ImageSettingField';
import { Button } from '@/components/ui/button';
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';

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
  general: 'General',
  branding: 'Branding',
  seo: 'SEO',
  media: 'Media',
  social: 'Social',
  code: 'Code',
};

export function Settings() {
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === 'super_admin';
  const canUpdate = useCan('settings.update');
  const canWriteCode = useCan('code.write');
  const canPublish = useCan('pages.publish');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<string>('general');
  const [homepages, setHomepages] = useState<Page[]>([]);

  // Reset dialog states
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetType, setResetType] = useState<'pages' | 'media' | 'database' | 'full' | null>(null);
  const [resetting, setResetting] = useState(false);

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

  const load = useCallback(async () => {
    try {
      setError(null);
      show((await api.settings.get()).settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
    // Without pages.read there is nothing to choose from
    setHomepages(await listPublishedPages().catch(() => []));
  }, [show]);

  useEffect(() => {
    void load();
  }, [load]);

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
      setError(null);

      show((await api.settings.update(changes)).settings);
      toast.success('Settings saved');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save settings';
      setError(message);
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

  const handleReset = async () => {
    if (!resetType) return;

    try {
      setResetting(true);
      setError(null);

      let message = '';
      switch (resetType) {
        case 'pages':
          await api.settings.reset.pages();
          message = 'All pages have been deleted';
          break;
        case 'media':
          await api.settings.reset.media();
          message = 'All media have been deleted';
          break;
        case 'database':
          await api.settings.reset.database();
          message = 'Database has been reset';
          break;
        case 'full':
          await api.settings.reset.full();
          message = 'PagePress has been fully reset to fresh state';
          break;
      }

      toast.success(message);
      await load();
      setResetDialogOpen(false);
      setResetType(null);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Reset failed';
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground">
          Configure your website settings and preferences
        </p>
      </div>

      {error && (
        <Card className="border-destructive">
          <CardContent className="pt-6">
            <p className="text-destructive" role="alert">{error}</p>
          </CardContent>
        </Card>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSave, showFirstError)} noValidate>
          <Tabs value={tab} onValueChange={setTab} className="space-y-6">
            <TabsList>
              {Object.entries(TABS).map(([value, label]) => (
                <TabsTrigger key={value} value={value}>{label}</TabsTrigger>
              ))}
              {isSuperAdmin && <TabsTrigger value="system">System</TabsTrigger>}
            </TabsList>

            {/* Read-only without settings.update; the tab buttons stay usable */}
            <fieldset disabled={!canUpdate} className="space-y-6">
            <TabsContent value="general">
              <Card>
                <CardHeader>
                  <CardTitle>General</CardTitle>
                  <CardDescription>Basic information about your website</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="siteTitle"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Site Title</FormLabel>
                        <FormControl>
                          <Input placeholder="My Awesome Website" {...field} />
                        </FormControl>
                        <FormDescription>The name of your website</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="siteDescription"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Site Description</FormLabel>
                        <FormControl>
                          <Textarea placeholder="" {...field} />
                        </FormControl>
                        <FormDescription>Used in search results and social shares, for pages without their own</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="siteUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Site URL</FormLabel>
                        <FormControl>
                          <Input placeholder="https://example.com" {...field} />
                        </FormControl>
                        <FormDescription>The full address of your website, for canonical links and the sitemap</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="language"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Language</FormLabel>
                        <FormControl>
                          <Input placeholder="en" {...field} />
                        </FormControl>
                        <FormDescription>The language of your content, such as en or de-AT</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="homepageId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Homepage</FormLabel>
                        <Select
                          value={field.value}
                          // Radix reports "" while the list is still loading
                          onValueChange={(value) => value && field.onChange(value)}
                          disabled={!canUpdate || !canPublish}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Choose a page" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value && !homepages.some((page) => page.id === field.value) && (
                              <SelectItem value={field.value}>Current homepage</SelectItem>
                            )}
                            {homepages.map((page) => (
                              <SelectItem key={page.id} value={page.id}>{page.title}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription>The published page visitors see first</FormDescription>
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
                  <CardTitle>Branding</CardTitle>
                  <CardDescription>Images that stand for your website</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="logoUrl"
                    render={({ field }) => (
                      <ImageSettingField
                        label="Logo"
                        description="Available as dynamic data, for example in the header template"
                        field={field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="faviconUrl"
                    render={({ field }) => (
                      <ImageSettingField
                        label="Favicon"
                        description="The icon in the browser tab, square and at least 32 pixels"
                        field={field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="socialImageUrl"
                    render={({ field }) => (
                      <ImageSettingField
                        label="Social Image"
                        description="Shown when a page without its own image is shared. Needs the Site URL"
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
                  <CardTitle>SEO</CardTitle>
                  <CardDescription>How search engines see your website</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="titleTemplate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Title Template</FormLabel>
                        <FormControl>
                          <Input placeholder="%page% | %site%" {...field} />
                        </FormControl>
                        <FormDescription>The browser title. %page% is the page title, %site% the site title</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="blogBasePath"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Blog Address</FormLabel>
                        <FormControl>
                          <Input placeholder="/blog" disabled={!canUpdate} {...field} />
                        </FormControl>
                        <FormDescription>
                          Where posts live: a post called "hello" is at this address followed by /hello. Changing it moves every post and redirects the old addresses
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
                          <FormLabel>Allow search engines</FormLabel>
                          <FormDescription>When off, every page asks not to be listed</FormDescription>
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
                  <CardTitle>Media</CardTitle>
                  <CardDescription>Limits for the files that are uploaded to the media library</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="mediaMaxUploadMb"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Largest file (MB)</FormLabel>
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
                        <FormDescription>Larger files are refused on upload. At most 100 MB</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="mediaAllowedKinds"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Kinds of file</FormLabel>
                        <div className="space-y-2">
                          {MEDIA_KINDS.map((kind) => (
                            <div key={kind} className="flex items-center justify-between gap-4">
                              <span>{KIND_PLURALS[kind]}</span>
                              <Switch
                                aria-label={`Allow ${KIND_PLURALS[kind]}`}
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
                        <FormDescription>Files of a kind that is switched off are refused. At least one must stay on</FormDescription>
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
                  <CardTitle>Social Media</CardTitle>
                  <CardDescription>Links to your profiles, available as dynamic data</CardDescription>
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

            <TabsContent value="code">
              <Card>
                <CardHeader>
                  <CardTitle>Code</CardTitle>
                  <CardDescription>Code that is put on every page</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {!canWriteCode && (
                    <p className="text-sm text-muted-foreground">
                      Changing code needs the permission to write custom code.
                    </p>
                  )}
                  <FormField
                    control={form.control}
                    name="googleAnalyticsId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Google Analytics ID</FormLabel>
                        <FormControl>
                          <Input placeholder="G-XXXXXXXXXX" {...field} readOnly={!canWriteCode} />
                        </FormControl>
                        <FormDescription>Your Google Analytics 4 measurement ID</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="customHeadCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Head Code</FormLabel>
                        <FormControl>
                          <Textarea placeholder="" {...field} readOnly={!canWriteCode} rows={6} className="font-mono" />
                        </FormControl>
                        <FormDescription>Script, style, link and meta tags, added to the head</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="customFooterCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Footer Code</FormLabel>
                        <FormControl>
                          <Textarea placeholder="" {...field} readOnly={!canWriteCode} rows={6} className="font-mono" />
                        </FormControl>
                        <FormDescription>Script tags, added at the end of the page</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            </fieldset>

            {/* System Settings (Super Admin Only) */}
            {isSuperAdmin && (
              <TabsContent value="system">
                <Card>
                  <CardHeader>
                    <CardTitle>System & Danger Zone</CardTitle>
                    <CardDescription>
                      Advanced system operations (Super Admin Only)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <h3 className="font-semibold text-sm">Reset Operations</h3>
                      <p className="text-sm text-muted-foreground mb-4">
                        These operations are permanent and cannot be undone. Choose carefully:
                      </p>

                      <div className="space-y-3">
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => {
                            setResetType('pages');
                            setResetDialogOpen(true);
                          }}
                          className="w-full justify-start"
                        >
                          Delete All Pages
                        </Button>
                        <p className="text-xs text-muted-foreground ml-4">
                          Permanently deletes all pages but keeps media, users, and settings
                        </p>

                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => {
                            setResetType('media');
                            setResetDialogOpen(true);
                          }}
                          className="w-full justify-start"
                        >
                          Delete All Media
                        </Button>
                        <p className="text-xs text-muted-foreground ml-4">
                          Permanently deletes all uploaded media files but keeps pages
                        </p>

                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => {
                            setResetType('database');
                            setResetDialogOpen(true);
                          }}
                          className="w-full justify-start"
                        >
                          Reset Database
                        </Button>
                        <p className="text-xs text-muted-foreground ml-4">
                          Deletes all pages, media, and templates but keeps users and roles
                        </p>

                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => {
                            setResetType('full');
                            setResetDialogOpen(true);
                          }}
                          className="w-full justify-start"
                        >
                          Factory Reset
                        </Button>
                        <p className="text-xs text-muted-foreground ml-4">
                          Resets PagePress to fresh state (current session preserved)
                        </p>
                      </div>

                      <p className="text-xs text-amber-600 dark:text-amber-400 mt-4 p-2 bg-amber-50 dark:bg-amber-950/20 rounded">
                        💡 For a complete wipe including all users, run: <code className="font-mono">./reset-pagepress.sh</code>
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            )}
          </Tabs>

          {/* Save bar, only while something is unsaved */}
          {canUpdate && form.formState.isDirty && (
            <div className="sticky bottom-0 z-10 mt-6 flex items-center justify-end gap-2 border-t bg-background py-4">
              <span className="mr-auto text-sm text-muted-foreground">You have unsaved changes</span>
              <Button type="button" variant="outline" disabled={saving} onClick={() => form.reset()}>
                Discard
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving...' : 'Save Settings'}
              </Button>
            </div>
          )}
        </form>
      </Form>

      {/* Reset Confirmation Dialog */}
      <AlertDialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Reset</AlertDialogTitle>
            <AlertDialogDescription>
              {resetType === 'pages' && 'This will permanently delete all pages. This action cannot be undone.'}
              {resetType === 'media' && 'This will permanently delete all media files. This action cannot be undone.'}
              {resetType === 'database' && 'This will permanently delete all pages, media, templates, and settings. Users and roles will be preserved. This action cannot be undone.'}
              {resetType === 'full' && 'This will reset PagePress to fresh state, deleting all content but preserving your current super admin session. This action cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogCancel disabled={resetting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleReset}
            disabled={resetting}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {resetting ? 'Resetting...' : 'Yes, reset now'}
          </AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
