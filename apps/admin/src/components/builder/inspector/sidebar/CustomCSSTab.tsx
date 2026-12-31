// PagePress v0.0.9 - 2025-12-04
// Custom CSS Tab - Allow users to write custom CSS for individual elements

import { useState, useCallback } from 'react';
import { useNode } from '@craftjs/core';
import { Info, Copy, Check, Code } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { ElementMetadata } from './types';
import { CodeLockedNotice } from '../../editor/CodeLockedNotice';
import { useCan } from '@/hooks/useCan';
import { useCodePanelStore } from '../../code/codePanelStore';
import { t } from '@/i18n';

interface CustomCSSTabProps {
  className?: string;
}

export function CustomCSSTab({ className }: CustomCSSTabProps) {
  const { metadata, actions, id } = useNode((node) => ({
    metadata: node.data.props.metadata as ElementMetadata | undefined,
    id: node.id,
  }));

  const canWriteCode = useCan('code.write');
  const elementId = metadata?.elementId || id;
  const css = metadata?.customCSS || '';
  const [copied, setCopied] = useState(false);
  const openCode = useCodePanelStore((state) => state.open);
  const openEditor = () => openCode({ kind: 'css', nodeId: id });

  const handleCSSChange = useCallback(
    (value: string) => {
      // Update the node metadata
      actions.setProp((props: { metadata?: ElementMetadata }) => {
        props.metadata = {
          ...props.metadata,
          elementId: metadata?.elementId || id,
          appliedClasses: metadata?.appliedClasses || [],
          customCSS: value,
        };
      });
    },
    [actions, id, metadata]
  );

  const handleCopy = useCallback(async () => {
    const fullCSS = generateScopedCSS(elementId, css);
    await navigator.clipboard.writeText(fullCSS);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [css, elementId]);

  return (
    <ScrollArea className={cn('h-full', className)}>
      <div className="p-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Code className="w-4 h-4 text-muted-foreground" />
            <Label className="text-sm font-medium">{t('Custom CSS')}</Label>
          </div>
          <div className="flex items-center gap-1">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={handleCopy}
                    disabled={!css}
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-green-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p>{copied ? t('Copied!') : t('Copy scoped CSS')}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>

        {!canWriteCode && <CodeLockedNotice />}

        {/* Info Banner */}
        <div className="flex items-start gap-2 p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
          <Info className="w-4 h-4 text-blue-500 mt-0.5 shrink-0" />
          <div className="text-xs text-muted-foreground space-y-1">
            <p>
              {t('Write CSS rules that will be scoped to this element. Use')}{' '}
              <code className="px-1 py-0.5 bg-muted rounded text-[10px]">
                %root%
              </code>{' '}{t('as a placeholder for the element selector.')}
            </p>
            <p className="text-muted-foreground/70">
              {t('Example:')}{' '}
              <code className="px-1 py-0.5 bg-muted rounded text-[10px]">
                %root%:hover {'{'} opacity: 0.8; {'}'}
              </code>
            </p>
          </div>
        </div>

        {/* Element ID Reference */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{t('Element ID:')}</span>
          <Badge variant="secondary" className="font-mono text-[10px]">
            #{elementId}
          </Badge>
        </div>

        {/* The CSS is written in the panel at the bottom */}
        <div className="space-y-2">
          <Button variant="outline" size="sm" className="h-8 w-full gap-1 text-xs" onClick={openEditor}>
            <Code className="h-3 w-3" aria-hidden="true" />
            {t('Edit CSS in the code panel')}
          </Button>
          <div className="flex items-center justify-between">
            <span className="text-xs text-red-500">{!validateCSS(css) && t('CSS may contain syntax errors')}</span>
            {css && canWriteCode && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => handleCSSChange('')}
              >
                {t('Clear')}
              </Button>
            )}
          </div>
        </div>

        {/* Quick Reference */}
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">
            {t('Quick Reference')}
          </Label>
          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
            {QUICK_REFERENCE.map((item) => (
              <button
                key={item.selector}
                type="button"
                disabled={!canWriteCode}
                className="flex items-center justify-between px-2 py-1.5 bg-muted/30 hover:bg-muted/50 rounded text-left transition-colors"
                onClick={() => {
                  const template = `${item.selector} {\n  \n}`;
                  handleCSSChange(css ? `${css}\n\n${template}` : template);
                  openEditor();
                }}
              >
                <code className="font-mono text-muted-foreground">
                  {item.selector}
                </code>
                <span className="text-muted-foreground/70">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Output Preview */}
        {css && (
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">
              {t('Generated CSS')}
            </Label>
            <div className="p-3 bg-muted/30 rounded-lg overflow-x-auto">
              <pre className="text-[10px] font-mono text-muted-foreground whitespace-pre-wrap">
                {generateScopedCSS(elementId, css)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}

// Quick reference selectors
const QUICK_REFERENCE = [
  { selector: '%root%', label: t('Element') },
  { selector: '%root%:hover', label: t('Hover') },
  { selector: '%root%:active', label: t('Active') },
  { selector: '%root%:focus', label: t('Focus') },
  { selector: '%root%::before', label: t('Before') },
  { selector: '%root%::after', label: t('After') },
  { selector: '%root% > *', label: t('Children') },
  { selector: '@media (max-width: 768px)', label: t('Mobile') },
];

// Basic CSS validation
function validateCSS(css: string): boolean {
  if (!css.trim()) return true;
  
  // Check for balanced braces
  let braceCount = 0;
  for (const char of css) {
    if (char === '{') braceCount++;
    if (char === '}') braceCount--;
    if (braceCount < 0) return false;
  }
  
  return braceCount === 0;
}

// Generate scoped CSS with element ID
function generateScopedCSS(elementId: string, css: string): string {
  if (!css.trim()) return '';
  
  // Replace %root% placeholder with actual element selector
  return css.replace(/%root%/g, `#${elementId}`);
}

export default CustomCSSTab;
