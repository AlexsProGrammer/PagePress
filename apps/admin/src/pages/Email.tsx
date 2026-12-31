// Email: the server, the texts, what was sent and the background tasks that failed. For super admins

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  DEFAULT_SMTP, EMAIL_TEMPLATES, EMAIL_TEMPLATE_LABELS, EMAIL_VARIABLES,
  type EmailLogEntry, type EmailTemplateName, type EmailText, type SmtpView,
} from '@pagepress/types';
import { api } from '@/api';
import { EmptyState } from '@/components/admin/EmptyState';
import { ErrorState } from '@/components/admin/ErrorState';
import { PageHeader } from '@/components/admin/PageHeader';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, formatDate } from '@/lib/format';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';

const failed = (error: unknown) => toast.error(errorMessage(error, t('The action failed')));

/** The HTML of an email, in a frame that runs nothing */
const Preview = ({ title, html }: { title: string; html: string }) => (
  <iframe title={title} sandbox="" srcDoc={html} className="h-96 w-full rounded-md border bg-white" />
);

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">{label}</label>
      <Input id={id} {...props} />
    </div>
  );
}

function ServerForm({ smtp, delivery }: { smtp: SmtpView; delivery: 'smtp' | 'capture' }) {
  const client = useQueryClient();
  const [form, setForm] = useState(smtp);
  const [password, setPassword] = useState('');
  const own = useAuthStore((state) => state.user?.email ?? '');
  const [to, setTo] = useState(own);
  const change = <K extends keyof SmtpView>(key: K, value: SmtpView[K]) => setForm((current) => ({ ...current, [key]: value }));

  const save = useMutation({
    mutationFn: () => {
      const { host, port, secure, user, from, fromName } = form;
      return api.email.saveServer({ host, port, secure, user, from, fromName, ...(password ? { password } : {}) });
    },
    onSuccess: (data) => {
      client.setQueryData(['email', 'server'], data);
      setForm(data.smtp);
      setPassword('');
      toast.success(t('Saved'));
    },
    onError: failed,
  });
  const test = useMutation({
    mutationFn: () => api.email.test(to),
    onSuccess: ({ status }) => toast.success(status === 'captured' ? t('Stored in the log, not sent') : t('The test email was sent')),
    onError: failed,
    onSettled: () => client.invalidateQueries({ queryKey: ['email', 'log'] }),
  });

  return (
    <div className="max-w-2xl space-y-6">
      {delivery === 'capture' && (
        <p role="note" className="rounded-md border bg-muted p-3 text-sm">
          {t('This server does not send emails: they are stored and shown in the log. Production servers send them.')}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>{t('SMTP server')}</CardTitle>
          <CardDescription>{t('Use the data of your email provider. The password is stored encrypted and never shown again.')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={(event: FormEvent) => { event.preventDefault(); save.mutate(); }}>
            <Field id="smtp-host" label={t('Server')} value={form.host} onChange={(e) => change('host', e.target.value)} placeholder="smtp.example.com" />
            <Field id="smtp-port" label={t('Port')} type="number" min={1} max={65535} value={form.port} onChange={(e) => change('port', Number(e.target.value))} />
            <label className="flex items-center justify-between gap-4 text-sm font-medium">
              {t('TLS from the start (port 465)')}
              <Switch checked={form.secure} onCheckedChange={(secure) => change('secure', secure)} />
            </label>
            <Field id="smtp-user" label={t('User')} value={form.user} onChange={(e) => change('user', e.target.value)} autoComplete="off" />
            <Field
              id="smtp-password" label={t('Password')} type="password" value={password} autoComplete="new-password"
              placeholder={form.hasPassword ? t('Stored. Leave empty to keep it') : ''} onChange={(e) => setPassword(e.target.value)}
            />
            <Field id="smtp-from" label={t('Sender address')} type="email" value={form.from} onChange={(e) => change('from', e.target.value)} />
            <Field id="smtp-from-name" label={t('Sender name')} value={form.fromName} onChange={(e) => change('fromName', e.target.value)} />
            <Button type="submit" loading={save.isPending}>{t('Save')}</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('Test')}</CardTitle>
          <CardDescription>{t('Save first. The test uses the stored settings.')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); test.mutate(); }}>
            <div className="min-w-0 flex-1 basis-60">
              <Field id="smtp-test" label={t('Send to')} type="email" value={to} onChange={(e) => setTo(e.target.value)} required />
            </div>
            <Button type="submit" variant="outline" loading={test.isPending}>{t('Send test email')}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function TemplateForm({ name, stored }: { name: EmailTemplateName; stored: EmailText }) {
  const client = useQueryClient();
  const [text, setText] = useState(stored);
  const preview = useMutation({ mutationFn: () => api.email.preview(name, text), onError: failed });
  const done = (message: string) => (data: { templates: Record<EmailTemplateName, EmailText> }) => {
    client.setQueryData(['email', 'templates'], data);
    setText(data.templates[name]);
    toast.success(message);
  };
  const save = useMutation({ mutationFn: () => api.email.saveTemplate(name, text), onSuccess: done(t('Saved')), onError: failed });
  const reset = useMutation({ mutationFn: () => api.email.resetTemplate(name), onSuccess: done(t('Back to the built-in text')), onError: failed });

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <Field id="template-subject" label={t('Subject')} value={text.subject} onChange={(e) => setText({ ...text, subject: e.target.value })} required />
      <div>
        <label htmlFor="template-body" className="mb-1 block text-sm font-medium">{t('Text')}</label>
        <Textarea id="template-body" rows={10} value={text.body} onChange={(e) => setText({ ...text, body: e.target.value })} required />
        <p className="mt-1 text-xs text-muted-foreground">
          {t('Placeholders:')}{' '}{EMAIL_VARIABLES[name].map((variable) => `{{${variable}}}`).join(' ')}{t('. A line with only {{link}} becomes a button.')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={save.isPending}>{t('Save')}</Button>
        <Button type="button" variant="outline" loading={preview.isPending} onClick={() => preview.mutate()}>{t('Preview')}</Button>
        <Button type="button" variant="ghost" disabled={reset.isPending} onClick={() => reset.mutate()}>{t('Use built-in text')}</Button>
      </div>
      {preview.data && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{preview.data.subject}</p>
          <Preview title={t('Email preview')} html={preview.data.html} />
          <pre aria-label={t('Plain text version')} className="whitespace-pre-wrap rounded-md border p-3 text-xs">{preview.data.text}</pre>
        </div>
      )}
    </form>
  );
}

function Templates() {
  const [name, setName] = useState<EmailTemplateName>('passwordReset');
  const query = useQuery({ queryKey: ['email', 'templates'], queryFn: api.email.templates });
  if (query.error) return <ErrorState message={errorMessage(query.error, t('Failed to load'))} onRetry={() => void query.refetch()} />;
  if (!query.data) return <ListSkeleton />;

  return (
    <Card className="max-w-2xl">
      <CardContent className="space-y-4 pt-6">
        <div>
          <label htmlFor="template-name" className="mb-1 block text-sm font-medium">{t('Email')}</label>
          <select
            id="template-name" className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            value={name} onChange={(e) => setName(e.target.value as EmailTemplateName)}
          >
            {EMAIL_TEMPLATES.map((key) => <option key={key} value={key}>{t(EMAIL_TEMPLATE_LABELS[key])}</option>)}
          </select>
        </div>
        <TemplateForm key={name} name={name} stored={query.data.templates[name]} />
      </CardContent>
    </Card>
  );
}

function Log() {
  const [open, setOpen] = useState<EmailLogEntry | null>(null);
  const query = useQuery({ queryKey: ['email', 'log'], queryFn: api.email.log, staleTime: 0 });
  const content = useQuery({ queryKey: ['email', 'content', open?.id], queryFn: () => api.email.content(open!.id), enabled: !!open });
  if (query.error) return <ErrorState message={errorMessage(query.error, t('Failed to load'))} onRetry={() => void query.refetch()} />;
  if (!query.data) return <ListSkeleton />;

  return (
    <Card>
      <CardContent className="pt-6">
        {query.data.entries.length === 0 ? <EmptyState title={t('No emails in the last 30 days.')} /> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('To')}</TableHead>
                <TableHead>{t('Subject')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('When')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-normal break-all">{entry.recipient}</TableCell>
                  <TableCell className="whitespace-normal">
                    {entry.hasContent
                      ? <button type="button" className="text-left underline underline-offset-4" onClick={() => setOpen(entry)}>{entry.subject}</button>
                      : entry.subject}
                    {entry.error && <span className="block text-xs text-destructive">{entry.error}</span>}
                  </TableCell>
                  <TableCell><Badge variant={entry.status === 'failed' ? 'destructive' : 'secondary'}>{entry.status}</Badge></TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{formatDate(entry.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Dialog open={!!open} onOpenChange={(value) => !value && setOpen(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>{open?.subject}</DialogTitle></DialogHeader>
            {content.data && (
              <>
                <Preview title={t('Email')} html={content.data.html} />
                <pre aria-label={t('Plain text version')} className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border p-3 text-xs">{content.data.text}</pre>
              </>
            )}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

function Jobs() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['email', 'jobs'], queryFn: api.email.jobs, staleTime: 0 });
  const act = useMutation({
    mutationFn: ({ id, retry }: { id: string; retry: boolean }) => (retry ? api.email.retryJob(id) : api.email.dismissJob(id)),
    onError: failed,
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: ['email', 'jobs'] }),
      client.invalidateQueries({ queryKey: ['dashboard', 'attention'] }),
    ]),
  });
  if (query.error) return <ErrorState message={errorMessage(query.error, t('Failed to load'))} onRetry={() => void query.refetch()} />;
  if (!query.data) return <ListSkeleton />;

  return (
    <Card>
      <CardContent className="pt-6">
        {query.data.jobs.length === 0 ? <EmptyState title={t('No background task failed.')} /> : (
          <ul className="divide-y">
            {query.data.jobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{job.type} <span className="font-normal text-muted-foreground">{formatDate(job.failedAt)}</span></p>
                  <p className="break-words text-destructive">{job.error}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ id: job.id, retry: true })}>{t('Try again')}</Button>
                  <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => act.mutate({ id: job.id, retry: false })}>{t('Dismiss')}</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function EmailPage() {
  const isSuperAdmin = useAuthStore((state) => state.user?.role === 'super_admin');
  const [params, setParams] = useSearchParams();
  const server = useQuery({ queryKey: ['email', 'server'], queryFn: api.email.server, enabled: isSuperAdmin });

  if (!isSuperAdmin) return <ErrorState message={t('Only the super admin manages email.')} />;

  return (
    <div className="space-y-6">
      <PageHeader title={t('Email')} description={t('The email server, the texts and what was sent')} />
      <Tabs value={params.get('tab') ?? 'server'} onValueChange={(tab) => setParams({ tab }, { replace: true })} className="space-y-6">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="server">{t('Server')}</TabsTrigger>
          <TabsTrigger value="templates">{t('Texts')}</TabsTrigger>
          <TabsTrigger value="log">{t('Log')}</TabsTrigger>
          <TabsTrigger value="jobs">{t('Failed tasks')}</TabsTrigger>
        </TabsList>
        <TabsContent value="server">
          {server.error && <ErrorState message={errorMessage(server.error, t('Failed to load'))} onRetry={() => void server.refetch()} />}
          {server.data
            ? <ServerForm smtp={server.data.smtp ?? DEFAULT_SMTP} delivery={server.data.delivery} />
            : !server.error && <ListSkeleton />}
        </TabsContent>
        <TabsContent value="templates"><Templates /></TabsContent>
        <TabsContent value="log"><Log /></TabsContent>
        <TabsContent value="jobs"><Jobs /></TabsContent>
      </Tabs>
    </div>
  );
}
