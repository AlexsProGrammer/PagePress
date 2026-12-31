// Moving a site: export, import with a report first, and the import of a WordPress file

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { TEMPLATE_PACKAGE_PARTS, TRANSFER_PARTS, type ConflictChoice, type TransferPart, type TransferReport } from '@pagepress/types';
import { api } from '@/api';
import { errorMessage } from '@/lib/format';
import { PageHeader } from '@/components/admin/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const PART_LABELS: Record<TransferPart, string> = {
  pages: 'Pages', templates: 'Templates', sections: 'Saved sections', globals: 'Global elements', types: 'Content types',
  entries: 'Posts and entries', classes: 'Style classes', theme: 'Theme', menus: 'Menus', media: 'Media files',
  settings: 'Settings', redirects: 'Redirects',
};
const CHOICE_LABELS: Record<ConflictChoice, string> = { skip: 'Keep mine', replace: 'Replace with the file', both: 'Keep both' };

function save(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function Choice({ value, onChange, label }: { value: ConflictChoice; onChange: (next: ConflictChoice) => void; label: string }) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as ConflictChoice)}>
      <SelectTrigger className="w-52" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>
        {Object.entries(CHOICE_LABELS).map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function Export() {
  const [parts, setParts] = useState<TransferPart[]>([...TRANSFER_PARTS]);
  const run = useMutation({
    mutationFn: () => api.transfer.export(parts),
    onSuccess: (blob) => save(blob, `pagepress-site-${new Date().toISOString().slice(0, 10)}.tar`),
    onError: (error) => toast.error(errorMessage(error, 'The export failed')),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Export</CardTitle>
        <CardDescription>One file with the chosen parts. Users, members, orders, messages, scripts, keys and secrets are never in it.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-1 sm:grid-cols-3">
          {TRANSFER_PARTS.map((part) => (
            <label key={part} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={parts.includes(part)}
                onChange={(event) => setParts(event.target.checked ? [...parts, part] : parts.filter((one) => one !== part))} />
              {PART_LABELS[part]}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => run.mutate()} disabled={parts.length === 0} loading={run.isPending}>Download file</Button>
          <Button variant="outline" onClick={() => setParts([...TEMPLATE_PACKAGE_PARTS])}>Choose a template package</Button>
          <Button variant="outline" onClick={() => setParts([...TRANSFER_PARTS])}>Choose everything</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function Import() {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<TransferReport | null>(null);
  const [all, setAll] = useState<ConflictChoice>('skip');
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({});
  const check = useMutation({
    mutationFn: (chosen: File) => api.transfer.report(chosen),
    onSuccess: setReport,
    onError: (error) => toast.error(errorMessage(error, 'The file cannot be read')),
  });
  const run = useMutation({
    mutationFn: () => api.transfer.import(file!, all, choices),
    onSuccess: (result) => {
      setReport(null);
      toast.success(`Imported: ${result.created} new, ${result.replaced} replaced, ${result.skipped} left as they were`);
    },
    onError: (error) => toast.error(errorMessage(error, 'The import failed. Nothing was changed')),
  });
  const shown = report?.items.filter((item) => item.status !== 'unchanged') ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import a site file</CardTitle>
        <CardDescription>You see what would happen before anything changes.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="site-file">Site file</Label>
        <Input id="site-file" type="file" accept=".tar" onChange={(event) => {
          const chosen = event.target.files?.[0] ?? null;
          setFile(chosen);
          setReport(null);
          setChoices({});
          if (chosen) check.mutate(chosen);
        }} />
        {report && (
          <>
            <p className="text-sm">
              {report.counts.new} new, {report.counts.changed} changed, {report.counts.conflict} conflicts, {report.counts.unchanged} unchanged, {report.counts.blocked} refused
            </p>
            <ul className="list-disc pl-5 text-sm text-muted-foreground">{report.notes.map((note) => <li key={note}>{note}</li>)}</ul>
            <div className="flex items-center gap-2 text-sm">For conflicts and changes: <Choice label="For all conflicts" value={all} onChange={setAll} /></div>
            {shown.length > 0 && (
              <div className="max-h-96 overflow-y-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Kind</TableHead><TableHead>Result</TableHead><TableHead>Choice</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {shown.map((item) => (
                      <TableRow key={item.key}>
                        <TableCell>{item.title}</TableCell>
                        <TableCell>{item.kind}</TableCell>
                        <TableCell><Badge variant="secondary">{item.status}</Badge> <span className="text-xs">{item.reason}</span></TableCell>
                        <TableCell>
                          {(item.status === 'conflict' || item.status === 'changed') && (
                            <Choice label={`Choice for ${item.title}`} value={choices[item.key] ?? all} onChange={(next) => setChoices({ ...choices, [item.key]: next })} />
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <Button onClick={() => run.mutate()} loading={run.isPending}>Import now</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Wordpress() {
  const list = useQuery({
    queryKey: ['wordpress-imports'],
    queryFn: api.transfer.wordpressList,
    refetchInterval: (query) => (query.state.data?.imports.some((one) => one.status === 'running') ? 2000 : false),
  });
  const start = useMutation({
    mutationFn: (file: File) => api.transfer.wordpress(file),
    onSuccess: () => { toast.success('The import runs in the background'); void list.refetch(); },
    onError: (error) => toast.error(errorMessage(error, 'The file cannot be imported')),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Import from WordPress</CardTitle>
        <CardDescription>
          Choose the export file of WordPress (Tools, Export). Pictures are downloaded from the old site. Pages built with Bricks or
          Elementor keep their headings, texts and pictures, not their design. Running it again adds only what is missing.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="wordpress-file">WordPress export file</Label>
        <Input id="wordpress-file" type="file" accept=".xml" disabled={start.isPending} onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) start.mutate(file);
          event.target.value = '';
        }} />
        {list.data?.imports.map((one) => (
          <div key={one.id} className="space-y-1 rounded-md border p-3 text-sm">
            <p>
              <Badge variant="secondary">{one.status}</Badge> {new Date(one.createdAt).toLocaleString()}: {one.done} of {one.total}
              {Object.entries(one.report.created).map(([kind, count]) => `, ${count} ${kind}`).join('')}
              {one.report.skipped > 0 && `, ${one.report.skipped} already there`}
            </p>
            {one.status === 'running' && <progress className="w-full" value={one.done} max={one.total || 1} />}
            <ul className="list-disc pl-5 text-muted-foreground">{one.report.notes.slice(0, 20).map((note) => <li key={note}>{note}</li>)}</ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function TransferPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Import and export" description="Move or copy a site, share templates, or come from WordPress." />
      <Export />
      <Import />
      <Wordpress />
    </div>
  );
}
