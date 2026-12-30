// PagePress v0.0.36 - 2026-12-30
// Redirects of old addresses, and the addresses that visitors asked for and that do not exist

import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { api, type MissingAddress, type Redirect } from '@/lib/api';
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

/** The same rule as the API: letters, digits and a few signs per part, no trailing slash */
const ADDRESS_PART = String.raw`[\w.~%-]+`;
const OLD_ADDRESS = new RegExp(`^/${ADDRESS_PART}(?:/${ADDRESS_PART})*$`);
const NEW_ADDRESS = new RegExp(`^/(?:${ADDRESS_PART}(?:/${ADDRESS_PART})*)?$`);

const redirectSchema = z.object({
  fromPath: z.string().regex(OLD_ADDRESS, 'Start with / and use letters, numbers, - . _ ~ % and /, without a trailing slash'),
  toPath: z.string().regex(NEW_ADDRESS, 'Start with / and use letters, numbers, - . _ ~ % and /'),
  status: z.enum(['301', '302']),
});
type RedirectFormData = z.infer<typeof redirectSchema>;

const DEFAULT_VALUES: RedirectFormData = { fromPath: '', toPath: '/', status: '301' };

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleString() : 'Never';
}

export function RedirectsPage() {
  const canUpdate = useCan('pages.update');
  const [redirects, setRedirects] = useState<Redirect[]>([]);
  const [missing, setMissing] = useState<MissingAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Redirect | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Redirect | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<RedirectFormData>({
    resolver: zodResolver(redirectSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [list, missingList] = await Promise.all([api.redirects.list({ limit: 100 }), api.redirects.missing(20)]);
      setRedirects(list.redirects);
      setMissing(missingList.paths);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load redirects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  const onSubmit = async (data: RedirectFormData) => {
    const body = { fromPath: data.fromPath, toPath: data.toPath, status: Number(data.status) as 301 | 302 };
    try {
      setSubmitting(true);
      if (editing) await api.redirects.update(editing.id, body);
      else await api.redirects.create(body);
      setDialogOpen(false);
      toast.success('Redirect saved');
      load();
    } catch (err) {
      form.setError('root', { message: err instanceof Error ? err.message : 'Failed to save the redirect' });
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      setSubmitting(true);
      await api.redirects.delete(toDelete.id);
      setToDelete(null);
      toast.success('Redirect deleted');
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete the redirect');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Redirects</h1>
          <p className="text-sm text-muted-foreground">
            When a page moves, its old address redirects automatically. Add more here, for old links from elsewhere.
          </p>
        </div>
        {canUpdate && <Button onClick={() => openCreate()}>Add redirect</Button>}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Missing addresses</CardTitle>
          <CardDescription>The addresses visitors asked for most, which do not exist. Redirect the ones that matter.</CardDescription>
        </CardHeader>
        <CardContent>
          {missing.length === 0 ? (
            <p className="text-sm text-muted-foreground">No visitor has asked for a missing address yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Address</TableHead>
                  <TableHead>Requests</TableHead>
                  <TableHead>Last request</TableHead>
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
                          Redirect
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
          <CardTitle>Redirects</CardTitle>
          <CardDescription>Old address, new address, and how often they were used</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : redirects.length === 0 ? (
            <p className="text-sm text-muted-foreground">No redirects yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Used</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {redirects.map((redirect) => (
                  <TableRow key={redirect.id}>
                    <TableCell className="font-mono text-xs">{redirect.fromPath}</TableCell>
                    <TableCell className="font-mono text-xs">{redirect.toPath}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{redirect.status === 301 ? 'Permanent' : 'Temporary'}</Badge>
                    </TableCell>
                    <TableCell>{redirect.hits}</TableCell>
                    <TableCell>{formatDate(redirect.lastHitAt)}</TableCell>
                    <TableCell className="text-right">
                      {canUpdate && (
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(redirect)}>Edit</Button>
                          <Button variant="ghost" size="sm" onClick={() => setToDelete(redirect)}>Delete</Button>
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit redirect' : 'Add redirect'}</DialogTitle>
            <DialogDescription>Visitors to the old address are sent to the new one</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="fromPath"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Old address</FormLabel>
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
                    <FormLabel>New address</FormLabel>
                    <FormControl>
                      <Input placeholder="/new-page" {...field} />
                    </FormControl>
                    <FormDescription>Use / for the homepage</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="301">Permanent (301): search engines move to the new address</SelectItem>
                        <SelectItem value="302">Temporary (302): the old address may come back</SelectItem>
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
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Save'}</Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete redirect?</DialogTitle>
            <DialogDescription>
              {toDelete ? `${toDelete.fromPath} will answer 404 again.` : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToDelete(null)}>Cancel</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={submitting}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
