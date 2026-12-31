// PagePress v0.0.43 - 2026-12-31
// Templates management page — manages page-level and section templates

import { PageHeader } from '@/components/admin/PageHeader';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api';
import { ErrorState } from '@/components/admin/ErrorState';
import { EmptyState } from '@/components/admin/EmptyState';
import { ListSkeleton } from '@/components/admin/Skeleton';
import { Pagination } from '@/components/admin/Pagination';
import { ReplaceTemplateDialog } from '@/components/templates/ReplaceTemplateDialog';
import { useListParams } from '@/hooks/useListParams';
import { UNSAVED_MESSAGE, useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { errorMessage, formatDate } from '@/lib/format';
import { toastTrashed } from '@/lib/trashActions';
import { useCan } from '@/hooks/useCan';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  api,
  type Page,
  type TemplateType,
  type SectionTemplate,
  type SectionTemplateCategory,
} from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { GlobalElementsTab } from '@/components/templates/GlobalElementsTab';
import { TemplatePreview } from '@/components/templates/TemplatePreview';
import { ConditionsEditor } from '@/components/templates/ConditionsEditor';
import { TemplateResolver } from '@/components/templates/TemplateResolver';
import { CONDITIONAL_TEMPLATE_KINDS, TEMPLATE_KINDS, type TemplateConditions } from '@pagepress/types';

// Template form schema
const templateSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  slug: z.string()
    .max(255)
    .regex(/^[a-z0-9-]*$/, 'Slug can only contain lowercase letters, numbers, and hyphens')
    .optional()
    .or(z.literal('')),
  templateType: z.enum(TEMPLATE_KINDS),
  published: z.boolean(),
  // Built by the editor from the choices there are; the server validates it
  conditions: z.custom<TemplateConditions | null>(),
});

type TemplateFormData = z.output<typeof templateSchema>;

// Section template form schema
const sectionTemplateSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  description: z.string().max(1000).optional().or(z.literal('')),
  category: z.enum([
    'hero', 'features', 'cta', 'contact', 'testimonials',
    'pricing', 'faq', 'footer', 'header', 'content', 'gallery', 'other',
  ]),
});

type SectionTemplateFormData = z.infer<typeof sectionTemplateSchema>;

const TEMPLATE_TYPE_LABELS: Record<string, string> = {
  header: 'Header',
  footer: 'Footer',
  notfound: '404 Page',
  single: 'Single entry',
  archive: 'Archive',
  category: 'Category',
  search: 'Search results',
  custom: 'Custom',
};

const hasConditions = (kind: TemplateType) => CONDITIONAL_TEMPLATE_KINDS.includes(kind);
const kindOptions = TEMPLATE_KINDS.map((kind) => (
  <SelectItem key={kind} value={kind}>{TEMPLATE_TYPE_LABELS[kind]}</SelectItem>
));

const CATEGORY_LABELS: Record<SectionTemplateCategory, string> = {
  hero: 'Hero',
  features: 'Features',
  cta: 'Call to Action',
  contact: 'Contact',
  testimonials: 'Testimonials',
  pricing: 'Pricing',
  faq: 'FAQ',
  footer: 'Footer',
  header: 'Header',
  content: 'Content',
  gallery: 'Gallery',
  other: 'Other',
};

export function Templates() {
  const navigate = useNavigate();
  const canCreate = useCan('templates.create');
  const canUpdate = useCan('templates.update');
  const canDelete = useCan('templates.delete');
  const canPublish = useCan('pages.publish');
  const canOpenBuilder = useCan('pages.read', 'pages.update', 'templates.update');
  const client = useQueryClient();
  const list = useListParams();
  const activeTab = list.get('tab', 'page-templates');
  // Each tab has filters of its own, so changing the tab starts clean
  const setActiveTab = (tab: string) => {
    list.setText('');
    list.set({ tab, search: null, type: null, category: null }, true);
  };
  const templateTypeFilter = list.get('type');
  const sectionCategoryFilter = list.get('category');

  const [createTemplateDialogOpen, setCreateTemplateDialogOpen] = useState(false);
  const [editTemplateDialogOpen, setEditTemplateDialogOpen] = useState(false);
  const [editSectionDialogOpen, setEditSectionDialogOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<Page | null>(null);
  const [selectedSection, setSelectedSection] = useState<SectionTemplate | null>(null);
  /** A template in use, waiting for its replacement */
  const [replacing, setReplacing] = useState<Page | null>(null);

  const templateParams = {
    page: list.page,
    limit: 20,
    templateType: templateTypeFilter === 'all' ? undefined : templateTypeFilter as TemplateType,
    search: list.search || undefined,
  };
  const templatesQuery = useQuery({
    queryKey: ['templates', 'list', templateParams],
    queryFn: ({ signal }) => api.templates.list(templateParams, signal),
    placeholderData: keepPreviousData,
    enabled: activeTab === 'page-templates',
  });
  const templates = templatesQuery.data?.templates ?? [];
  const systemQuery = useQuery({ queryKey: ['templates', 'system'], queryFn: () => api.templates.getSystem() });
  const systemTemplates: Record<string, Page | null> = systemQuery.data?.systemTemplates ?? {};

  const sectionParams = {
    page: list.page,
    limit: 20,
    category: sectionCategoryFilter === 'all' ? undefined : sectionCategoryFilter as SectionTemplateCategory,
    search: list.search || undefined,
  };
  const sectionsQuery = useQuery({
    queryKey: ['section-templates', sectionParams],
    queryFn: ({ signal }) => api.sectionTemplates.list(sectionParams, signal),
    placeholderData: keepPreviousData,
    enabled: activeTab === 'section-templates',
  });
  const sectionTemplates = sectionsQuery.data?.sectionTemplates ?? [];

  const refreshTemplates = () => client.invalidateQueries({ queryKey: ['templates'] });
  const refreshSections = () => client.invalidateQueries({ queryKey: ['section-templates'] });

  // ─── Forms ─────────────────────────────────────────────────────
  const createTemplateForm = useForm<TemplateFormData>({
    resolver: zodResolver(templateSchema),
    defaultValues: { title: '', slug: '', templateType: 'custom', published: false, conditions: null },
  });

  const editTemplateForm = useForm<TemplateFormData>({
    resolver: zodResolver(templateSchema),
    defaultValues: { title: '', slug: '', templateType: 'custom', published: false, conditions: null },
  });

  const editSectionForm = useForm<SectionTemplateFormData>({
    resolver: zodResolver(sectionTemplateSchema),
    defaultValues: { name: '', description: '', category: 'other' },
  });

  const createKind = useWatch({ control: createTemplateForm.control, name: 'templateType' });
  const createConditions = useWatch({ control: createTemplateForm.control, name: 'conditions' });
  const editKind = useWatch({ control: editTemplateForm.control, name: 'templateType' });
  const editConditions = useWatch({ control: editTemplateForm.control, name: 'conditions' });

  // ─── Page Template CRUD ─────────────────────────────────────
  const createTemplate = useMutation({
    mutationFn: (data: TemplateFormData) => api.templates.create({
      title: data.title,
      templateType: data.templateType,
      published: data.published,
      ...(hasConditions(data.templateType) ? { conditions: data.conditions } : {}),
      ...(data.slug ? { slug: data.slug } : {}),
    }),
    onSuccess: () => {
      setCreateTemplateDialogOpen(false);
      createTemplateForm.reset();
      toast.success('Template created');
      void refreshTemplates();
    },
    // The form keeps what was typed
    onError: (error) => createTemplateForm.setError('root', { message: errorMessage(error, 'Failed to create template') }),
  });

  const editTemplate = useMutation({
    mutationFn: ({ id, data }: { id: string; data: TemplateFormData }) => api.templates.update(id, {
      title: data.title,
      slug: data.slug || undefined,
      templateType: data.templateType,
      published: data.published,
      conditions: hasConditions(data.templateType) ? data.conditions : null,
    }),
    onSuccess: () => {
      setEditTemplateDialogOpen(false);
      setSelectedTemplate(null);
      toast.success('Template updated');
      void refreshTemplates();
    },
    onError: (error) => editTemplateForm.setError('root', { message: errorMessage(error, 'Failed to update template') }),
  });

  const removeTemplate = useMutation({
    mutationFn: ({ template, replacementId }: { template: Page; replacementId?: string }) =>
      api.templates.delete(template.id, replacementId),
    onSuccess: (_data, { template }) => {
      setReplacing(null);
      toastTrashed(`Moved "${template.title}" to the trash`, [{ id: template.id, kind: 'template' }], client);
      void refreshTemplates();
    },
    onError: (error, { template }) => {
      // 409: the template is in use and needs a replacement
      if (error instanceof ApiError && error.status === 409) setReplacing(template);
      else toast.error(errorMessage(error, 'Failed to delete template'));
    },
  });

  const duplicateTemplate = useMutation({
    mutationFn: (template: Page) => api.templates.duplicate(template.id),
    onSuccess: () => {
      toast.success('Template duplicated');
      void refreshTemplates();
    },
    onError: (error) => toast.error(errorMessage(error, 'Failed to duplicate template')),
  });

  // ─── Section Template CRUD ─────────────────────────────────
  const editSection = useMutation({
    mutationFn: ({ id, data }: { id: string; data: SectionTemplateFormData }) =>
      api.sectionTemplates.update(id, { name: data.name, description: data.description || null, category: data.category }),
    onSuccess: () => {
      setEditSectionDialogOpen(false);
      setSelectedSection(null);
      toast.success('Section template updated');
      void refreshSections();
    },
    onError: (error) => editSectionForm.setError('root', { message: errorMessage(error, 'Failed to update') }),
  });

  const removeSection = useMutation({
    mutationFn: (section: SectionTemplate) => api.sectionTemplates.delete(section.id),
    onSuccess: (_data, section) => {
      toastTrashed(`Moved "${section.name}" to the trash`, [{ id: section.id, kind: 'sectionTemplate' }], client);
      void refreshSections();
    },
    onError: (error) => toast.error(errorMessage(error, 'Failed to delete section template')),
  });

  const importSections = useMutation({
    mutationFn: async (file: File) => {
      const data = JSON.parse(await file.text()) as { templates: Array<{ name: string; description?: string; category?: string; contentJson: Record<string, unknown> }> };
      if (!data.templates || !Array.isArray(data.templates)) throw new Error('Invalid template file format');
      return api.sectionTemplates.import(data.templates);
    },
    onSuccess: ({ count }) => {
      toast.success(`Imported ${count} templates`);
      void refreshSections();
    },
    onError: (error) => toast.error(errorMessage(error, 'Failed to import')),
  });

  const handleImportSections = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) importSections.mutate(file);
    };
    input.click();
  };

  const handleExportSections = async () => {
    try {
      const params: { category?: string } = {};
      if (sectionCategoryFilter !== 'all') params.category = sectionCategoryFilter;
      const response = await api.sectionTemplates.export(params);
      const blob = new Blob([JSON.stringify(response, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `section-templates-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${response.count} templates`);
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to export'));
    }
  };

  // ─── Unsaved changes ────────────────────────────────────────
  const dirty = (createTemplateDialogOpen && createTemplateForm.formState.isDirty)
    || (editTemplateDialogOpen && editTemplateForm.formState.isDirty)
    || (editSectionDialogOpen && editSectionForm.formState.isDirty);
  useUnsavedChanges(dirty);
  /** Closing a dialog with changes asks first */
  const guard = (setOpen: (open: boolean) => void) => (open: boolean) => {
    if (open || !dirty || window.confirm(UNSAVED_MESSAGE)) setOpen(open);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Templates" description="Manage templates for headers, footers, entries and lists, and reusable sections" />

      {/* System Templates Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['header', 'footer', 'notfound'] as const).map((type) => {
          const tmpl = systemTemplates[type];
          return (
            <Card key={type}>
              <CardHeader className="pb-2">
                <CardDescription>{TEMPLATE_TYPE_LABELS[type]} Template</CardDescription>
                <CardTitle className="text-lg">
                  {tmpl ? tmpl.title : 'Not Set'}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {tmpl ? (
                  <div className="flex gap-2">
                    {canOpenBuilder && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/pages/${tmpl.id}/edit`)}
                      >
                        Edit in Builder
                      </Button>
                    )}
                    <Badge variant={tmpl.published ? 'default' : 'secondary'}>
                      {tmpl.published ? 'Active' : 'Draft'}
                    </Badge>
                  </div>
                ) : canCreate && (
                  <Button
                    size="sm"
                    onClick={() => {
                      createTemplateForm.reset({
                        title: `${TEMPLATE_TYPE_LABELS[type]} Template`,
                        slug: '',
                        templateType: type,
                        published: false,
                        conditions: null,
                      });
                      setCreateTemplateDialogOpen(true);
                    }}
                  >
                    Create {TEMPLATE_TYPE_LABELS[type]}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="page-templates">Page Templates</TabsTrigger>
          <TabsTrigger value="section-templates">Section Templates</TabsTrigger>
          <TabsTrigger value="global-elements">Global Elements</TabsTrigger>
        </TabsList>

        {/* Page Templates Tab */}
        <TabsContent value="page-templates" className="space-y-4">
          {/* Filters */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex flex-wrap gap-4">
                <div className="flex-1 min-w-[200px]">
                  <Input
                    placeholder="Search templates..."
                    aria-label="Search templates"
                    value={list.text}
                    onChange={(e) => list.setText(e.target.value)}
                  />
                </div>
                <Select
                  value={templateTypeFilter}
                  onValueChange={(v) => list.set({ type: v === 'all' ? null : v })}
                >
                  <SelectTrigger className="w-[180px]" aria-label="Template type">
                    <SelectValue placeholder="Template Type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    {kindOptions}
                  </SelectContent>
                </Select>
                {canCreate && (
                  <Button onClick={() => {
                    createTemplateForm.reset({ title: '', slug: '', templateType: 'custom', published: false, conditions: null });
                    setCreateTemplateDialogOpen(true);
                  }}>
                    Create Template
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <TemplateResolver />

          {/* Templates Table */}
          <Card>
            <CardHeader>
              <CardTitle>All Templates</CardTitle>
              <CardDescription>
                {templatesQuery.data?.pagination.total ?? 0} templates
              </CardDescription>
            </CardHeader>
            <CardContent>
              {templatesQuery.error && <ErrorState message={errorMessage(templatesQuery.error, 'Failed to load templates')} onRetry={() => void templatesQuery.refetch()} />}
              {templatesQuery.isPending ? (
                <ListSkeleton />
              ) : templates.length === 0 ? (
                <EmptyState title="No templates found." />
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Updated</TableHead>
                        <TableHead className="w-[70px]">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {templates.map((tmpl) => (
                        <TableRow key={tmpl.id}>
                          <TableCell className="font-medium">{tmpl.title}</TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {TEMPLATE_TYPE_LABELS[tmpl.templateType || 'custom']}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={tmpl.published ? 'default' : 'secondary'}>
                              {tmpl.published ? 'Active' : 'Draft'}
                            </Badge>
                            {tmpl.hasDraft && <Badge variant="outline" className="ml-1">Changed</Badge>}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDate(tmpl.updatedAt)}
                          </TableCell>
                          <TableCell>
                            {(canOpenBuilder || canUpdate || canCreate || canDelete) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" aria-label={`Actions for ${tmpl.title}`}>•••</Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canOpenBuilder && (
                                  <DropdownMenuItem onClick={() => navigate(`/pages/${tmpl.id}/edit`)}>
                                    Edit in Builder
                                  </DropdownMenuItem>
                                )}
                                {canUpdate && (
                                  <DropdownMenuItem onClick={() => {
                                    setSelectedTemplate(tmpl);
                                    editTemplateForm.reset({
                                      title: tmpl.title,
                                      slug: tmpl.slug,
                                      templateType: (tmpl.templateType || 'custom') as TemplateType,
                                      published: tmpl.published,
                                      conditions: tmpl.conditions ?? null,
                                    });
                                    setEditTemplateDialogOpen(true);
                                  }}>
                                    Edit Details
                                  </DropdownMenuItem>
                                )}
                                {canCreate && (
                                  <DropdownMenuItem onClick={() => duplicateTemplate.mutate(tmpl)}>
                                    Duplicate
                                  </DropdownMenuItem>
                                )}
                                {canDelete && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive"
                                      onClick={() => removeTemplate.mutate({ template: tmpl })}
                                    >
                                      Move to trash
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  <Pagination
                    page={list.page}
                    totalPages={templatesQuery.data?.pagination.totalPages ?? 0}
                    onChange={(page) => list.set({ page: String(page) })}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Section Templates Tab */}
        <TabsContent value="section-templates" className="space-y-4">
          {/* Filters */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex flex-wrap gap-4">
                <div className="flex-1 min-w-[200px]">
                  <Input
                    placeholder="Search section templates..."
                    aria-label="Search section templates"
                    value={list.text}
                    onChange={(e) => list.setText(e.target.value)}
                  />
                </div>
                <Select
                  value={sectionCategoryFilter}
                  onValueChange={(v) => list.set({ category: v === 'all' ? null : v })}
                >
                  <SelectTrigger className="w-[180px]" aria-label="Category">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                      <SelectItem key={key} value={key}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {canCreate && (
                  <Button variant="outline" loading={importSections.isPending} onClick={handleImportSections}>
                    Import
                  </Button>
                )}
                <Button variant="outline" onClick={handleExportSections}>
                  Export
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Section Templates Grid */}
          <Card>
            <CardHeader>
              <CardTitle>Section Template Library</CardTitle>
              <CardDescription>
                {sectionsQuery.data?.pagination.total ?? 0} section templates.
                Save elements from the builder using right-click → "Save as Template".
              </CardDescription>
            </CardHeader>
            <CardContent>
              {sectionsQuery.error && <ErrorState message={errorMessage(sectionsQuery.error, 'Failed to load section templates')} onRetry={() => void sectionsQuery.refetch()} />}
              {sectionsQuery.isPending ? (
                <ListSkeleton />
              ) : sectionTemplates.length === 0 ? (
                <EmptyState title="No section templates found. Save elements from the builder to build your library." />
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {sectionTemplates.map((section) => (
                      <Card key={section.id} className="group relative">
                        <CardHeader className="pb-2">
                          <div className="flex items-start justify-between">
                            <div>
                              <CardTitle className="text-sm font-medium">{section.name}</CardTitle>
                              {section.description && (
                                <CardDescription className="text-xs mt-1 line-clamp-2">
                                  {section.description}
                                </CardDescription>
                              )}
                            </div>
                            {(canUpdate || canDelete) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-6 w-6 p-0" aria-label={`Actions for ${section.name}`}>•••</Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canUpdate && (
                                  <DropdownMenuItem onClick={() => {
                                    setSelectedSection(section);
                                    editSectionForm.reset({
                                      name: section.name,
                                      description: section.description || '',
                                      category: section.category,
                                    });
                                    setEditSectionDialogOpen(true);
                                  }}>
                                    Edit Details
                                  </DropdownMenuItem>
                                )}
                                {canDelete && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive"
                                      onClick={() => removeSection.mutate(section)}
                                    >
                                      Move to trash
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent className="pt-0">
                          <div className="mb-2">
                            <TemplatePreview id={section.id} name={section.name} />
                          </div>
                          <Badge variant="outline" className="text-xs">
                            {CATEGORY_LABELS[section.category] || section.category}
                          </Badge>
                          {section.incomplete && (
                            <p className="mt-2 text-xs text-destructive">
                              Incomplete: saved by an earlier version without its contents.
                            </p>
                          )}
                          <p className="text-xs text-muted-foreground mt-2">
                            {formatDate(section.updatedAt)}
                          </p>
                        </CardContent>
                      </Card>
                    ))}
                  </div>

                  <Pagination
                    page={list.page}
                    totalPages={sectionsQuery.data?.pagination.totalPages ?? 0}
                    onChange={(page) => list.set({ page: String(page) })}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="global-elements" className="space-y-4">
          <GlobalElementsTab />
        </TabsContent>
      </Tabs>

      {/* Create Template Dialog */}
      <Dialog open={createTemplateDialogOpen} onOpenChange={guard(setCreateTemplateDialogOpen)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Create Template</DialogTitle>
            <DialogDescription>
              Create a new page template. Edit its content in the visual builder.
            </DialogDescription>
          </DialogHeader>
          <Form {...createTemplateForm}>
            <form onSubmit={createTemplateForm.handleSubmit((data) => createTemplate.mutateAsync(data).catch(() => undefined))} className="space-y-4">
              <FormField
                control={createTemplateForm.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Title</FormLabel>
                    <FormControl><Input placeholder="My Template" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={createTemplateForm.control}
                name="slug"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Slug (optional)</FormLabel>
                    <FormControl><Input placeholder="my-template" {...field} /></FormControl>
                    <FormDescription>Leave empty to auto-generate</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={createTemplateForm.control}
                name="templateType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Template Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {kindOptions}
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Header, footer and entry templates are used where their rules say. There is only one 404 page.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {hasConditions(createKind) && (
                <ConditionsEditor
                  value={createConditions}
                  onChange={(conditions) => createTemplateForm.setValue('conditions', conditions, { shouldDirty: true })}
                />
              )}
              <FormField
                control={createTemplateForm.control}
                name="published"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormControl>
                      <input type="checkbox" checked={field.value} onChange={field.onChange} disabled={!canPublish} className="h-4 w-4" />
                    </FormControl>
                    <FormLabel className="mt-0!">Activate immediately</FormLabel>
                  </FormItem>
                )}
              />
              {createTemplateForm.formState.errors.root && (
                <p className="text-sm text-destructive">{createTemplateForm.formState.errors.root.message}</p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => guard(setCreateTemplateDialogOpen)(false)}>Cancel</Button>
                <Button type="submit" loading={createTemplate.isPending}>
                  {createTemplate.isPending ? 'Creating...' : 'Create Template'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Edit Template Dialog */}
      <Dialog open={editTemplateDialogOpen} onOpenChange={guard(setEditTemplateDialogOpen)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Edit Template</DialogTitle>
            <DialogDescription>Update template details.</DialogDescription>
          </DialogHeader>
          <Form {...editTemplateForm}>
            <form onSubmit={editTemplateForm.handleSubmit((data) => selectedTemplate && editTemplate.mutateAsync({ id: selectedTemplate.id, data }).catch(() => undefined))} className="space-y-4">
              <FormField
                control={editTemplateForm.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Title</FormLabel>
                    <FormControl><Input {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={editTemplateForm.control}
                name="slug"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Slug</FormLabel>
                    <FormControl><Input {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={editTemplateForm.control}
                name="templateType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Template Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {kindOptions}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {hasConditions(editKind) && (
                <ConditionsEditor
                  value={editConditions}
                  onChange={(conditions) => editTemplateForm.setValue('conditions', conditions, { shouldDirty: true })}
                />
              )}
              <FormField
                control={editTemplateForm.control}
                name="published"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2">
                    <FormControl>
                      <input type="checkbox" checked={field.value} onChange={field.onChange} disabled={!canPublish} className="h-4 w-4" />
                    </FormControl>
                    <FormLabel className="mt-0!">Active</FormLabel>
                  </FormItem>
                )}
              />
              {editTemplateForm.formState.errors.root && (
                <p className="text-sm text-destructive">{editTemplateForm.formState.errors.root.message}</p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => guard(setEditTemplateDialogOpen)(false)}>Cancel</Button>
                <Button type="submit" loading={editTemplate.isPending}>
                  {editTemplate.isPending ? 'Saving...' : 'Save Changes'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {replacing && (
        <ReplaceTemplateDialog
          template={replacing}
          busy={removeTemplate.isPending}
          onClose={() => setReplacing(null)}
          onConfirm={(replacementId) => removeTemplate.mutate({ template: replacing, replacementId })}
        />
      )}

      {/* Edit Section Template Dialog */}
      <Dialog open={editSectionDialogOpen} onOpenChange={guard(setEditSectionDialogOpen)}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Edit Section Template</DialogTitle>
            <DialogDescription>Update section template details.</DialogDescription>
          </DialogHeader>
          <Form {...editSectionForm}>
            <form onSubmit={editSectionForm.handleSubmit((data) => selectedSection && editSection.mutateAsync({ id: selectedSection.id, data }).catch(() => undefined))} className="space-y-4">
              <FormField
                control={editSectionForm.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name</FormLabel>
                    <FormControl><Input {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={editSectionForm.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl><Textarea rows={3} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={editSectionForm.control}
                name="category"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Category</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                          <SelectItem key={key} value={key}>{label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {editSectionForm.formState.errors.root && (
                <p className="text-sm text-destructive">{editSectionForm.formState.errors.root.message}</p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => guard(setEditSectionDialogOpen)(false)}>Cancel</Button>
                <Button type="submit" loading={editSection.isPending}>
                  {editSection.isPending ? 'Saving...' : 'Save Changes'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
