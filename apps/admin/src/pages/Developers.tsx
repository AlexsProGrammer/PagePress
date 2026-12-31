// API keys of the public API, and webhooks with their deliveries

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { WEBHOOK_EVENTS, type WebhookSummary } from '@pagepress/types';
import { api } from '@/api';
import { errorMessage } from '@/lib/format';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const when = (value: string | null) => (value ? new Date(value).toLocaleString() : 'Never');

/** A list of ticks that is one value of a form */
function Ticks({ options, value, onChange }: { options: readonly string[]; value: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border p-3 sm:grid-cols-2">
      {options.map((option) => (
        <label key={option} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={value.includes(option)}
            onChange={(event) => onChange(event.target.checked ? [...value, option] : value.filter((one) => one !== option))} />
          {option}
        </label>
      ))}
    </div>
  );
}

/** A secret that is shown once */
function Once({ label, value }: { label: string; value: string }) {
  return (
    <div role="status" className="space-y-1 rounded-md border border-amber-500 p-3">
      <p className="text-sm font-medium">{label}: copy it now, it is not shown again.</p>
      <code className="block break-all text-sm" data-testid="secret">{value}</code>
    </div>
  );
}

const keySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  permissions: z.array(z.string()).min(1, 'Choose at least one permission'),
  expiresAt: z.string(),
  rateLimit: z.string().regex(/^[1-9]\d{0,3}$/, 'A number from 1 to 9999'),
});

function ApiKeys() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['api-keys'], queryFn: api.apiKeys.list });
  const [secret, setSecret] = useState('');
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const form = useForm<z.infer<typeof keySchema>>({ resolver: zodResolver(keySchema), defaultValues: { name: '', permissions: [], expiresAt: '', rateLimit: '300' } });
  const refresh = () => client.invalidateQueries({ queryKey: ['api-keys'] });
  const create = useMutation({
    mutationFn: (data: z.infer<typeof keySchema>) => api.apiKeys.create({
      name: data.name, permissions: data.permissions, rateLimit: Number(data.rateLimit),
      expiresAt: data.expiresAt ? new Date(`${data.expiresAt}T23:59:59`).toISOString() : null,
    }),
    onSuccess: ({ key }) => { setSecret(key); form.reset(); void refresh(); },
    onError: (error) => form.setError('root', { message: errorMessage(error, 'The key was not made') }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.apiKeys.delete(id),
    onSuccess: () => { setToDelete(null); toast.success('Key deleted'); void refresh(); },
    onError: (error) => toast.error(errorMessage(error, 'The key was not deleted')),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>API keys</CardTitle>
        <CardDescription>
          For other programs, with the permissions you give. See the <a className="underline" href="/api/v1/docs" target="_blank" rel="noreferrer">documentation of the API</a>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.error && <ErrorState message={errorMessage(query.error, 'Failed to load the keys')} onRetry={() => void query.refetch()} />}
        {secret && <Once label="Your new key" value={secret} />}
        {(query.data?.keys.length ?? 0) > 0 && (
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Starts with</TableHead><TableHead>Permissions</TableHead><TableHead>Ends</TableHead><TableHead>Last use</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {query.data!.keys.map((key) => (
                <TableRow key={key.id}>
                  <TableCell>{key.name}<span className="block text-xs text-muted-foreground">by {key.createdBy}</span></TableCell>
                  <TableCell className="font-mono text-xs">{key.prefix}…</TableCell>
                  <TableCell className="max-w-64 text-xs">{key.permissions.join(', ')}</TableCell>
                  <TableCell>{when(key.expiresAt)}</TableCell>
                  <TableCell>{when(key.lastUsedAt)}</TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="sm" onClick={() => setToDelete(key)}>Delete</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Form {...form}>
          <form className="space-y-3" onSubmit={form.handleSubmit((data) => create.mutate(data))}>
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Name of the key</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="permissions" render={({ field }) => (
              <FormItem><FormLabel>Permissions</FormLabel><Ticks options={query.data?.available ?? []} value={field.value} onChange={field.onChange} /><FormMessage /></FormItem>
            )} />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField control={form.control} name="expiresAt" render={({ field }) => (
                <FormItem><FormLabel>Last day (optional)</FormLabel><FormControl><Input type="date" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="rateLimit" render={({ field }) => (
                <FormItem><FormLabel>Requests per minute</FormLabel><FormControl><Input inputMode="numeric" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            </div>
            {form.formState.errors.root && <p className="text-sm text-destructive">{form.formState.errors.root.message}</p>}
            <Button type="submit" loading={create.isPending}>Create key</Button>
          </form>
        </Form>
      </CardContent>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)} title="Delete key?"
        description={toDelete ? `Programs that use "${toDelete.name}" stop working.` : ''} confirmLabel="Delete" busy={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)} />
    </Card>
  );
}

const hookSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  url: z.url({ protocol: /^https?$/, error: 'Enter an address starting with https://' }),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, 'Choose at least one event'),
});

function Deliveries({ hook }: { hook: WebhookSummary }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['deliveries', hook.id], queryFn: () => api.webhooks.deliveries(hook.id), refetchInterval: 5000 });
  const resend = useMutation({
    mutationFn: (id: string) => api.webhooks.resend(hook.id, id),
    onSuccess: () => { toast.success('It is sent again'); void client.invalidateQueries({ queryKey: ['deliveries', hook.id] }); },
    onError: (error) => toast.error(errorMessage(error, 'Failed to send again')),
  });
  if (!query.data?.deliveries.length) return <p className="text-sm text-muted-foreground">Nothing was sent yet.</p>;
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Event</TableHead><TableHead>Time</TableHead><TableHead>Result</TableHead><TableHead /></TableRow></TableHeader>
      <TableBody>
        {query.data.deliveries.map((delivery) => (
          <TableRow key={delivery.id}>
            <TableCell>{delivery.event}</TableCell>
            <TableCell>{when(delivery.createdAt)}</TableCell>
            <TableCell><Badge variant="secondary">{delivery.status}</Badge> <span className="text-xs">{delivery.error ?? delivery.responseStatus}</span></TableCell>
            <TableCell className="text-right"><Button variant="ghost" size="sm" onClick={() => resend.mutate(delivery.id)}>Send again</Button></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Webhooks() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['webhooks'], queryFn: api.webhooks.list });
  const [secret, setSecret] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<WebhookSummary | null>(null);
  const form = useForm<z.infer<typeof hookSchema>>({ resolver: zodResolver(hookSchema), defaultValues: { name: '', url: '', events: [] } });
  const refresh = () => client.invalidateQueries({ queryKey: ['webhooks'] });
  const create = useMutation({
    mutationFn: (data: z.infer<typeof hookSchema>) => api.webhooks.create(data),
    onSuccess: (made) => { setSecret(made.secret); form.reset(); void refresh(); },
    onError: (error) => form.setError('root', { message: errorMessage(error, 'The webhook was not saved') }),
  });
  const toggle = useMutation({
    mutationFn: (hook: WebhookSummary) => api.webhooks.update(hook.id, { name: hook.name, url: hook.url, events: hook.events, enabled: !hook.enabled }),
    onSuccess: () => void refresh(),
    onError: (error) => toast.error(errorMessage(error, 'The webhook was not saved')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.webhooks.delete(id),
    onSuccess: () => { setToDelete(null); toast.success('Webhook deleted'); void refresh(); },
    onError: (error) => toast.error(errorMessage(error, 'The webhook was not deleted')),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Webhooks</CardTitle>
        <CardDescription>
          PagePress sends a signed message to your address when something happens. The header X-PagePress-Signature holds
          t=time,v1=HMAC-SHA256 of &quot;time.body&quot; with the secret. Addresses in private networks are refused.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.error && <ErrorState message={errorMessage(query.error, 'Failed to load the webhooks')} onRetry={() => void query.refetch()} />}
        {secret && <Once label="The secret of the webhook" value={secret} />}
        {query.data?.webhooks.map((hook) => (
          <div key={hook.id} className="space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{hook.name}</span>
              <span className="break-all font-mono text-xs">{hook.url}</span>
              {!hook.enabled && <Badge variant="secondary">Off</Badge>}
              <span className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setOpen(open === hook.id ? null : hook.id)}>Deliveries</Button>
                <Button variant="ghost" size="sm" onClick={() => toggle.mutate(hook)}>{hook.enabled ? 'Switch off' : 'Switch on'}</Button>
                <Button variant="ghost" size="sm" onClick={() => setToDelete(hook)}>Delete</Button>
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{hook.events.join(', ')}</p>
            {open === hook.id && <Deliveries hook={hook} />}
          </div>
        ))}
        <Form {...form}>
          <form className="space-y-3" onSubmit={form.handleSubmit((data) => create.mutate(data))}>
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Name of the webhook</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="url" render={({ field }) => (
              <FormItem><FormLabel>Address</FormLabel><FormControl><Input placeholder="https://" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="events" render={({ field }) => (
              <FormItem>
                <FormLabel>Events</FormLabel><Ticks options={WEBHOOK_EVENTS} value={field.value} onChange={field.onChange} />
                <FormDescription>Field values are sent with entries and form messages.</FormDescription><FormMessage />
              </FormItem>
            )} />
            {form.formState.errors.root && <p className="text-sm text-destructive">{form.formState.errors.root.message}</p>}
            <Button type="submit" loading={create.isPending}>Add webhook</Button>
          </form>
        </Form>
      </CardContent>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(value) => !value && setToDelete(null)} title="Delete webhook?"
        description={toDelete ? `Nothing is sent to "${toDelete.name}" any more, and its list of deliveries goes.` : ''} confirmLabel="Delete"
        busy={remove.isPending} onConfirm={() => toDelete && remove.mutate(toDelete.id)} />
    </Card>
  );
}

export function DevelopersPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="API and webhooks" description="Let other programs read and change your site, and tell them when something happens." />
      <ApiKeys />
      <Webhooks />
    </div>
  );
}
