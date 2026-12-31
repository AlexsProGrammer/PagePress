// PagePress v0.0.11 - 2025-12-04
// HTML Attributes Tab - Custom name/value pairs with ARIA presets

import { useState, useCallback } from 'react';
import { useNode } from '@craftjs/core';
import { Trash2, Code2, Info, GripVertical, ChevronDown } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { ElementMetadata, CustomAttribute } from './types';
import { generateAttributeId } from './types';
import { t } from '@/i18n';

interface AttributesTabProps {
  className?: string;
}

// Common HTML attributes suggestions
const COMMON_ATTRIBUTES = [
  { name: 'data-testid', description: t('Testing identifier') },
  { name: 'data-analytics', description: t('Analytics tracking') },
  { name: 'aria-label', description: t('Accessibility label') },
  { name: 'aria-describedby', description: t('Description reference') },
  { name: 'aria-hidden', description: t('Hide from screen readers') },
  { name: 'role', description: t('ARIA role') },
  { name: 'tabindex', description: t('Tab order') },
  { name: 'title', description: t('Tooltip text') },
  { name: 'rel', description: t('Link relationship') },
  { name: 'target', description: t('Link target') },
  { name: 'download', description: t('Download attribute') },
  { name: 'data-aos', description: t('Animate on scroll') },
];

// ARIA role presets for common UI patterns
const ARIA_ROLE_PRESETS = [
  { value: 'none', label: t('None'), description: t('No ARIA role') },
  { value: 'button', label: t('Button'), description: t('Interactive button element') },
  { value: 'link', label: t('Link'), description: t('Navigational link') },
  { value: 'navigation', label: t('Navigation'), description: t('Navigation landmark') },
  { value: 'main', label: t('Main'), description: t('Main content area') },
  { value: 'banner', label: t('Banner'), description: t('Site header') },
  { value: 'contentinfo', label: t('Content Info'), description: t('Site footer') },
  { value: 'complementary', label: t('Complementary'), description: t('Sidebar/aside') },
  { value: 'article', label: t('Article'), description: t('Self-contained content') },
  { value: 'region', label: t('Region'), description: t('Generic landmark') },
  { value: 'search', label: t('Search'), description: t('Search functionality') },
  { value: 'form', label: t('Form'), description: t('Form container') },
  { value: 'list', label: t('List'), description: t('List container') },
  { value: 'listitem', label: t('List Item'), description: t('Item in a list') },
  { value: 'menu', label: t('Menu'), description: t('Menu widget') },
  { value: 'menuitem', label: t('Menu Item'), description: t('Item in a menu') },
  { value: 'dialog', label: t('Dialog'), description: t('Modal dialog') },
  { value: 'alert', label: t('Alert'), description: t('Important message') },
  { value: 'alertdialog', label: t('Alert Dialog'), description: t('Alert requiring response') },
  { value: 'tab', label: t('Tab'), description: t('Tab control') },
  { value: 'tabpanel', label: t('Tab Panel'), description: t('Tab content') },
  { value: 'tablist', label: t('Tab List'), description: t('Tab container') },
  { value: 'img', label: t('Image'), description: t('Image content') },
  { value: 'presentation', label: t('Presentation'), description: t('Decorative only') },
];

const ARIA_STATE_PRESETS: Record<string, { value: string; label: string }[]> = {
  'aria-expanded': [
    { value: 'true', label: t('True') },
    { value: 'false', label: t('False') },
  ],
  'aria-pressed': [
    { value: 'true', label: t('True') },
    { value: 'false', label: t('False') },
    { value: 'mixed', label: t('Mixed') },
  ],
  'aria-hidden': [
    { value: 'true', label: t('True') },
    { value: 'false', label: t('False') },
  ],
  'aria-selected': [
    { value: 'true', label: t('True') },
    { value: 'false', label: t('False') },
  ],
};

export default function AttributesTab({ className }: AttributesTabProps) {
  const {
    actions: { setProp },
    attributes,
    nodeId,
  } = useNode((node) => ({
    nodeId: node.id,
    attributes: (node.data.props.metadata as ElementMetadata | undefined)?.customAttributes || [],
  }));

  const [showSuggestions, setShowSuggestions] = useState(false);
  const [ariaStatesOpen, setAriaStatesOpen] = useState(true);

  const updateMetadata = useCallback((newAttributes: CustomAttribute[]) => {
    setProp((props: Record<string, unknown>) => {
      const metadata = (props.metadata || { elementId: `pp-${nodeId}`, appliedClasses: [] }) as ElementMetadata;
      props.metadata = {
        ...metadata,
        customAttributes: newAttributes,
      };
    });
  }, [setProp, nodeId]);

  const handleUpdateAttribute = useCallback((id: string, field: 'name' | 'value', value: string) => {
    const newAttributes = attributes.map((attr) =>
      attr.id === id ? { ...attr, [field]: value } : attr
    );
    updateMetadata(newAttributes);
  }, [attributes, updateMetadata]);

  const handleRemoveAttribute = useCallback((id: string) => {
    const newAttributes = attributes.filter((attr) => attr.id !== id);
    updateMetadata(newAttributes);
  }, [attributes, updateMetadata]);

  const handleClearAll = useCallback(() => {
    updateMetadata([]);
  }, [updateMetadata]);

  const handleAddCommonAttribute = useCallback((name: string) => {
    if (attributes.some(attr => attr.name === name)) {
      toast.error(t('Attribute "{{name}}" already exists', { name: name }));
      return;
    }
    const newAttribute: CustomAttribute = {
      id: generateAttributeId(),
      name,
      value: '',
    };
    updateMetadata([...attributes, newAttribute]);
    toast.success(t('Attribute "{{name}}" added', { name: name }));
  }, [attributes, updateMetadata]);

  // Handle ARIA role preset change
  const handleAriaRoleChange = useCallback(
    (role: string) => {
      const realRole = role === 'none' ? '' : role;
      const existingRole = attributes.find((attr) => attr.name === 'role');
      if (existingRole) {
        if (realRole) {
          handleUpdateAttribute(existingRole.id, 'value', realRole);
        } else {
          handleRemoveAttribute(existingRole.id);
        }
      } else if (realRole) {
        const newAttribute: CustomAttribute = {
          id: generateAttributeId(),
          name: 'role',
          value: realRole,
        };
        updateMetadata([...attributes, newAttribute]);
      }
    },
    [attributes, handleUpdateAttribute, handleRemoveAttribute, updateMetadata]
  );

  // Handle ARIA state preset change
  const handleAriaStateChange = useCallback(
    (attributeName: string, value: string) => {
      const realValue = value === 'none' ? '' : value;
      const existingAttr = attributes.find((attr) => attr.name === attributeName);
      if (existingAttr) {
        if (realValue) {
          handleUpdateAttribute(existingAttr.id, 'value', realValue);
        } else {
          handleRemoveAttribute(existingAttr.id);
        }
      } else if (realValue) {
        const newAttribute: CustomAttribute = {
          id: generateAttributeId(),
          name: attributeName,
          value: realValue,
        };
        updateMetadata([...attributes, newAttribute]);
      }
    },
    [attributes, handleUpdateAttribute, handleRemoveAttribute, updateMetadata]
  );

  const unusedCommonAttributes = COMMON_ATTRIBUTES.filter(
    (common) => !attributes.some((attr) => attr.name === common.name)
  );

  return (
    <ScrollArea className="h-full">
      <div className={cn('space-y-4 p-4', className)}>
        {/* ARIA Role Selector */}
        <div className="space-y-2">
          <Label className="text-xs">{t('ARIA Role')}</Label>
          <Select
            value={attributes.find((attr) => attr.name === 'role')?.value || 'none'}
            onValueChange={handleAriaRoleChange}
          >
            <SelectTrigger aria-label={t('ARIA Role')} className="h-8 text-sm">
              <SelectValue placeholder={t('Select role...')} />
            </SelectTrigger>
            <SelectContent>
              {ARIA_ROLE_PRESETS.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  <div className="flex flex-col">
                    <span className="text-sm">{preset.label}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {preset.description}
                    </span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* ARIA States & Properties */}
        <Collapsible open={ariaStatesOpen} onOpenChange={setAriaStatesOpen}>
          <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium hover:text-foreground w-full">
            <ChevronDown className={cn(
              'h-4 w-4 transition-transform',
              !ariaStatesOpen && '-rotate-90'
            )} />
            {t('Accessibility (ARIA)')}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3 space-y-4 pl-2 border-l-2 border-muted ml-1">
            {/* ARIA States */}
            <div className="space-y-2">
              <Label className="text-xs">{t('Common ARIA States')}</Label>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(ARIA_STATE_PRESETS).slice(0, 4).map(([attrName, options]) => {
                  const currentValue =
                    attributes.find((a) => a.name === attrName)?.value || 'none';
                  return (
                    <div key={attrName} className="space-y-1">
                      <Label className="text-[10px] text-muted-foreground">
                        {attrName}
                      </Label>
                      <Select
                        value={currentValue}
                        onValueChange={(v) => handleAriaStateChange(attrName, v)}
                      >
                        <SelectTrigger className="h-7 text-[10px]">
                          <SelectValue placeholder="—" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none" className="text-[10px]">
                            {t('None')}
                          </SelectItem>
                          {options.map((opt) => (
                            <SelectItem
                              key={opt.value}
                              value={opt.value}
                              className="text-[10px]"
                            >
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ARIA Label/Description Inputs */}
            <div className="space-y-2">
              <Label className="text-xs">{t('Accessibility Labels')}</Label>
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">
                    {t('aria-label')}
                  </Label>
                  <Input
                    className="h-8 text-xs"
                    placeholder={t('Accessible name...')}
                    value={
                      attributes.find((a) => a.name === 'aria-label')?.value || ''
                    }
                    onChange={(e) =>
                      handleAriaStateChange('aria-label', e.target.value)
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">
                    {t('aria-describedby')}
                  </Label>
                  <Input aria-label="aria-describedby"
                    className="h-8 text-xs"
                    placeholder={t('Element ID reference...')}
                    value={
                      attributes.find((a) => a.name === 'aria-describedby')
                        ?.value || ''
                    }
                    onChange={(e) =>
                      handleAriaStateChange('aria-describedby', e.target.value)
                    }
                  />
                </div>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>

        {/* Info Banner */}
        <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
          <Info className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
          <p className="text-xs text-muted-foreground">
            {t('Add custom HTML attributes like')}{' '}
            <code className="px-1 py-0.5 bg-muted rounded text-[10px]">
              data-*
            </code>
            ,{' '}
            <code className="px-1 py-0.5 bg-muted rounded text-[10px]">
              aria-*
            </code>
            {t(', or any other valid HTML attribute.')}
          </p>
        </div>

        {/* Attributes List */}
        <div className="space-y-2">
          {attributes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Code2 className="w-8 h-8 text-muted-foreground/40 mb-2" />
              <p className="text-sm text-muted-foreground">
                {t('No custom attributes')}
              </p>
              <p className="text-xs text-muted-foreground/70 mt-1">
                {t('Click + to add an attribute')}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {attributes.map((attribute) => (
                <AttributeRow
                  key={attribute.id}
                  attribute={attribute}
                  onUpdate={handleUpdateAttribute}
                  onRemove={handleRemoveAttribute}
                />
              ))}
            </div>
          )}
        </div>

        {/* Clear All Button */}
        {attributes.length > 1 && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full h-8 text-xs text-muted-foreground hover:text-red-500"
            onClick={handleClearAll}
          >
            {t('Clear all attributes')}
          </Button>
        )}

        {/* Common Attributes Suggestions */}
        {unusedCommonAttributes.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">
                {t('Quick Add')}
              </Label>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 text-[10px] text-muted-foreground"
                onClick={() => setShowSuggestions(!showSuggestions)}
              >
                {showSuggestions ? t('Hide') : t('Show all')}
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(showSuggestions
                ? unusedCommonAttributes
                : unusedCommonAttributes.slice(0, 4)
              ).map((common) => (
                <TooltipProvider key={common.name}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        className="px-2 py-1 text-[10px] bg-muted/50 hover:bg-muted rounded-md transition-colors font-mono"
                        onClick={() => handleAddCommonAttribute(common.name)}
                      >
                        {common.name}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      <p>{common.description}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ))}
            </div>
          </div>
        )}

        {/* Generated HTML Preview */}
        {attributes.length > 0 && attributes.some((a) => a.name) && (
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              {t('HTML Preview')}
            </Label>
            <div className="p-3 bg-muted/30 rounded-lg overflow-x-auto">
              <pre className="text-[10px] font-mono text-muted-foreground whitespace-pre-wrap">
                {generateHTMLPreview(attributes)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}

interface AttributeRowProps {
  attribute: CustomAttribute;
  onUpdate: (id: string, field: 'name' | 'value', value: string) => void;
  onRemove: (id: string) => void;
}

function AttributeRow({
  attribute,
  onUpdate,
  onRemove,
}: AttributeRowProps) {

  return (
    <div className="group flex items-start gap-1.5 p-2 bg-muted/30 hover:bg-muted/50 rounded-lg transition-colors">
      {/* Drag Handle (visual only for now) */}
      <div className="pt-2 opacity-0 group-hover:opacity-100 transition-opacity cursor-grab">
        <GripVertical className="w-3 h-3 text-muted-foreground/50" />
      </div>

      {/* Attribute Inputs */}
      <div className="flex-1 grid grid-cols-2 gap-1.5">
        <Input
          value={attribute.name}
          onChange={(e) => onUpdate(attribute.id, 'name', e.target.value)}
          placeholder="name"
          className="h-8 text-xs font-mono bg-background/50"
        />
        <Input
          value={attribute.value}
          onChange={(e) => onUpdate(attribute.id, 'value', e.target.value)}
          placeholder="value"
          className="h-8 text-xs font-mono bg-background/50"
        />
      </div>

      {/* Remove Button */}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-red-500"
              onClick={() => onRemove(attribute.id)}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">
            <p>{t('Remove attribute')}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}

function generateHTMLPreview(attributes: CustomAttribute[]): string {
  const validAttrs = attributes.filter((attr) => attr.name);
  if (validAttrs.length === 0) return '';

  const attrString = validAttrs
    .map((attr) =>
      attr.value ? `${attr.name}="${attr.value}"` : attr.name
    )
    .join('\n  ');

  return `<element\n  ${attrString}\n>`;
}
