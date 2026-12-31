// The Templates panel: global elements and section templates

import { useState, useMemo, useEffect, useCallback } from 'react';
import { useEditor } from '@craftjs/core';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Library, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';
import { api, type SectionTemplate, type SectionTemplateCategory } from '@/api';
import { cn } from '@/lib/utils';
import { insertAfterSelection, templateTree } from '../../utils/nodeTree';
import { useGlobalElementActions } from '../../globals/globalElementActions';
import { useBuilderContext } from '../../context';
import { StarterSections } from './StarterSections';
import { t as translate } from '@/i18n';

const SECTION_CATEGORY_LABELS: Record<SectionTemplateCategory, string> = {
  hero: translate('Hero'),
  features: translate('Features'),
  cta: translate('Call to Action'),
  contact: translate('Contact'),
  testimonials: translate('Testimonials'),
  pricing: translate('Pricing'),
  faq: 'FAQ',
  footer: translate('Footer'),
  header: translate('Header'),
  content: translate('Content'),
  gallery: translate('Gallery'),
  other: translate('Other'),
};

/** A list that could not be loaded, with a way to try again */
function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div role="alert" className="space-y-2 py-4 text-center text-sm">
      <p className="text-destructive">{error.message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>{translate('Try again')}</Button>
    </div>
  );
}

/** The global elements, to put on the page as a reference */
function GlobalElementList() {
  const { insertReference } = useGlobalElementActions();
  const { page } = useBuilderContext();
  const { data, error, refetch } = useQuery({
    queryKey: ['global-elements'],
    queryFn: async () => (await api.globalElements.list()).globalElements,
    refetchOnMount: 'always',
    retry: false,
  });
  // Nothing to insert from an earlier version's leftovers, and no element goes into itself
  const elements = (data ?? []).filter((e) => !e.leftover && e.id !== page.id);

  if (error) return <LoadError error={error} onRetry={() => void refetch()} />;
  if (elements.length === 0) return null;

  return (
    <div className="space-y-2 border-b pb-3">
      <p className="text-sm font-medium">{translate('Global elements')}</p>
      {elements.map((element) => (
        <button
          key={element.id}
          type="button"
          onClick={() => insertReference(element.id, element.name)}
          className="w-full rounded-lg border border-purple-300 bg-card p-3 text-left text-sm font-medium transition-colors hover:bg-accent"
        >
          🌐 {element.name}
        </button>
      ))}
    </div>
  );
}

/**
 * Section Templates panel — browse and insert saved section templates
 */
export function TemplatesPanel() {
  const { actions, query } = useEditor();
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [templates, setTemplates] = useState<SectionTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<Error | null>(null);

  const loadTemplates = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const params: Record<string, unknown> = { limit: 100 };
      if (categoryFilter !== 'all') params.category = categoryFilter;
      if (searchQuery) params.search = searchQuery;
      const response = await api.sectionTemplates.list(
        params as Parameters<typeof api.sectionTemplates.list>[0]
      );
      setTemplates(response.sectionTemplates);
    } catch (error) {
      setLoadError(error instanceof Error ? error : new Error(translate('Failed to load the templates')));
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, searchQuery]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const handleInsertTemplate = useCallback((template: SectionTemplate) => {
    try {
      actions.selectNode(insertAfterSelection(query, actions, templateTree(template.contentJson)));
      toast.success(translate('Inserted "{{name}}"', { name: template.name }));
    } catch (err) {
      console.error('Failed to insert template:', err);
      toast.error(translate('Failed to insert template'), { description: err instanceof Error ? err.message : undefined });
    }
  }, [actions, query]);

  // Group templates by category
  const groupedTemplates = useMemo(() => {
    const groups: Record<string, SectionTemplate[]> = {};
    for (const t of templates) {
      const key = t.category;
      if (!groups[key]) groups[key] = [];
      groups[key].push(t);
    }
    return groups;
  }, [templates]);

  return (
    <div className="flex flex-col h-full">
      {/* Search and filter */}
      <div className="p-3 border-b space-y-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder={translate('Search templates...')}
            aria-label={translate('Search templates')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 h-8 text-sm"
          />
        </div>
        <select
          aria-label={translate('Category')}
          className="w-full h-8 text-sm border rounded-md px-2 bg-background"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="all">{translate('All Categories')}</option>
          {Object.entries(SECTION_CATEGORY_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-3 space-y-2">
          <GlobalElementList />
          {loadError ? (
            <LoadError error={loadError} onRetry={() => void loadTemplates()} />
          ) : loading ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary" />
            </div>
          ) : templates.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">
              {searchQuery || categoryFilter !== 'all'
                ? translate('No templates match your filter')
                : translate('No section templates yet. Right-click an element and select "Save as Template" to create one.')}
            </div>
          ) : (
            Object.entries(groupedTemplates).map(([category, items]) => (
              <Collapsible key={category} defaultOpen>
                <CollapsibleTrigger className="flex items-center justify-between w-full py-2 px-1 hover:bg-muted/50 rounded-md">
                  <div className="flex items-center gap-2">
                    <Library className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">
                      {SECTION_CATEGORY_LABELS[category as SectionTemplateCategory] || category}
                    </span>
                    <span className="text-xs text-muted-foreground">({items.length})</span>
                  </div>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="space-y-2 py-2">
                    {items.map((template) => (
                      <button
                        key={template.id}
                        type="button"
                        onClick={() => handleInsertTemplate(template)}
                        className={cn(
                          'flex flex-col gap-1 w-full p-3 rounded-lg border bg-card text-left',
                          'hover:bg-accent hover:border-primary/50 cursor-pointer transition-colors'
                        )}
                      >
                        <span className="text-sm font-medium">{template.name}</span>
                        {template.description && (
                          <span className="text-xs text-muted-foreground line-clamp-2">
                            {template.description}
                          </span>
                        )}
                        <Badge variant="outline" className="text-[10px] w-fit mt-1">
                          {SECTION_CATEGORY_LABELS[template.category] || template.category}
                        </Badge>
                        {template.incomplete && (
                          <Badge variant="destructive" className="text-[10px] w-fit">
                            {translate('Incomplete: inserts without its contents')}
                          </Badge>
                        )}
                      </button>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            ))
          )}
          <StarterSections search={searchQuery} />
        </div>
      </ScrollArea>

      <div className="p-3 border-t">
        <p className="text-xs text-muted-foreground text-center">
          {translate('Click to insert into canvas')}
        </p>
      </div>
    </div>
  );
}

