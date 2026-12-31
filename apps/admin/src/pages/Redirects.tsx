// PagePress v0.0.43 - 2026-12-31
// Redirects of old addresses, and the addresses that visitors asked for and that do not exist

import { ErrorState } from '@/components/admin/ErrorState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { PageHeader } from '@/components/admin/PageHeader';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage } from '@/lib/format';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { api, type MissingAddress, type Redirect } from '@/api';
import { useCan } from '@/hooks/useCan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { t, dateLocale } from '@/i18n';

/** The same rule as the API: letters, digits and a few signs per part, no trailing slash */
const ADDRESS_PART = String.raw`[\w.~%-]+`;
const OLD_ADDRESS = new RegExp(`^/${ADDRESS_PART}(?:/${ADDRESS_PART})*$`);
const NEW_ADDRESS = new RegExp(`^/(?:${ADDRESS_PART}(?:/${ADDRESS_PART})*)?$`);

const redirectSchema = z.object({
  fromPath: z.string().regex(OLD_ADDRESS, t('Start with / and use letters, numbers, - . _ ~ % and /, without a trailing slash')),
  toPath: z.string().regex(NEW_ADDRESS, t('Start with / and use letters, numbers, - . _ ~ % and /')),
  status: z.enum(['301', '302']),
});
type RedirectFormData = z.infer<typeof redirectSchema>;

const DEFAULT_VALUES: RedirectFormData = { fromPath: '', toPath: '/', status: '301' };

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString(dateLocale) : t('Never');
}

export function RedirectsPage() {
  const canUpdate = useCan('pages.update');
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['redirects'],
    queryFn: async () => {
      const [list, missingList] = await Promise.all([api.redirects.list({ limit: 100 }), api.redirects.missing(20)]);
      return { redirects: list.redirects, missing: missingList.paths };
    },
  });
  const redirects: Redirect[] = query.data?.redirects ?? [];
  const missing: MissingAddress[] = query.data?.missing ?? [];
  const loading = query.isPending;
  const [editing, setEditing] = useState<Redirect | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Redirect | null>(null);

  const form = useForm<RedirectFormData>({
    resolver: zodResolver(redirectSchema),
    defaultValues: DEFAULT_VALUES,
  });

  /** Open the dialog for a new redirect, optionally from an address that was missing */
  const openCreate = (fromPath = '') => {
    setEditing(null);
    form.reset({ ...DEFAULT_VALUES, fromPath });
    setDialogOpen(true);
  };

  const openEdit = (redirect: Redirect) => {
    setEditing(redirect);
    form.reset({ fromPath: redirect.fromPath, toPath: redirect.toPath, status: String(redirect.status) as '301' | '302' });
    setDialogOpen(true);
  };

  const refresh = () => client.invalidateQueries({ queryKey: ['redirects'] });

  const save = useMutation({
    mutationFn: async (data: RedirectFormData) => {
      const body = { fromPath: data.fromPath, toPath: data.toPath, status: Number(data.status) as 301 | 302 };
      if (editing) await api.redirects.update(editing.id, body);
      else await api.redirects.create(body);
    },
    onSuccess: () => {
      setDialogOpen(false);
      toast.success(t('Redirect saved'));
      void refresh();
    },
    onError: (err) => form.setError('root', { message: errorMessage(err, t('Failed to save the redirect')) }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.redirects.delete(id),
    onSuccess: () => {
      setToDelete(null);
      toast.success(t('Redirect deleted'));
      void refresh();
    },
    onError: (err) => toast.error(errorMessage(err, t('Failed to delete the redirect'))),
  });

  const dirty = dialogOpen && form.formState.isDirty;
  useUnsavedChanges(dirty);
  const closeDialog = (open: boolean) => {
    if (open || !dirty || window.confirm(UNSAVED_MESSAGE)) setDialogOpen(open);
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Redirects')} description={t('When a page moves, its old address redirects automatically. Add more here, for old links from elsewhere.')}>
        {canUpdate && <Button onClick={() => openCreate()}>{t('Add redirect')}</Button>}
      </PageHeader>

      {query.error && <ErrorState message={errorMessage(query.error, t('Failed to load redirects'))} onRetry={() => void query.refetch()} />}

      <Card>
        <CardHeader>
          <CardTitle>{t('Missing addresses')}</CardTitle>
          <CardDescription>{t('The addresses visitors asked for most, which do not exist. Redirect the ones that matter.')}</CardDescription>
        </CardHeader>
        <CardContent>
          {missing.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('No visitor has asked for a missing address yet.')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Address')}</TableHead>
                  <TableHead>{t('Requests')}</TableHead>
                  <TableHead>{t('Last request')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {missing.map((address) => (
                  <TableRow key={address.path}>
                    <TableCell className="font-mono text-xs">{address.path}</TableCell>
                    <TableCell>{address.hits}</TableCell>
                    <TableCell>{formatDate(address.lastHitAt)}</TableCell>
                    <TableCell className="text-right">
                      {canUpdate && (
                        <Button variant="outline" size="sm" onClick={() => openCreate(address.path)}>
                          {t('Redirect')}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('Redirects')}</CardTitle>
          <CardDescription>{t('Old address, new address, and how often they were used')}</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
          ) : redirects.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('No redirects yet.')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('From')}</TableHead>
                  <TableHead>{t('To')}</TableHead>
                  <TableHead>{t('Type')}</TableHead>
                  <TableHead>{t('Used')}</TableHead>
                  <TableHead>{t('Last used')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {redirects.map((redirect) => (
                  <TableRow key={redirect.id}>
                    <TableCell className="font-mono text-xs">{redirect.fromPath}</TableCell>
                    <TableCell className="font-mono text-xs">{redirect.toPath}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{redirect.status === 301 ? t('Permanent') : t('Temporary')}</Badge>
                    </TableCell>
                    <TableCell>{redirect.hits}</TableCell>
                    <TableCell>{formatDate(redirect.lastHitAt)}</TableCell>
                    <TableCell className="text-right">
                      {canUpdate && (
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(redirect)}>{t('Edit')}</Button>
                          <Button variant="ghost" size="sm" onClick={() => setToDelete(redirect)}>{t('Delete')}</Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={closeDialog}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{editing ? t('Edit redirect') : t('Add redirect')}</DialogTitle>
            <DialogDescription>{t('Visitors to the old address are sent to the new one')}</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((data) => save.mutateAsync(data).catch(() => undefined))} className="space-y-4">
              <FormField
                control={form.control}
                name="fromPath"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Old address')}</FormLabel>
                    <FormControl>
                      <Input placeholder="/old-page" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="toPath"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('New address')}</FormLabel>
                    <FormControl>
                      <Input placeholder="/new-page" {...field} />
                    </FormControl>
                    <FormDescription>{t('Use / for the homepage')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Type')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="301">{t('Permanent (301): search engines move to the new address')}</SelectItem>
                        <SelectItem value="302">{t('Temporary (302): the old address may come back')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {form.formState.errors.root && (
                <p className="text-sm text-destructive">{form.formState.errors.root.message}</p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => closeDialog(false)}>{t('Cancel')}</Button>
                <Button type="submit" loading={save.isPending}>{save.isPending ? t('Saving…') : t('Save')}</Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('Delete redirect?')}
        description={toDelete ? t('{{fromPath}} will answer 404 again.', { fromPath: toDelete.fromPath }) : ''}
        confirmLabel={t('Delete')}
        busy={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}
