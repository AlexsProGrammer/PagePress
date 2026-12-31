// PagePress v0.0.31 - 2026-12-30
// Global breakpoints settings tab

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { DEFAULT_BREAKPOINT_WIDTHS, themeBreakpoints, type BreakpointWidths, type NarrowBreakpointId } from '@pagepress/types';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useGlobalSettingsStore } from '../globalSettingsStore';
import { useBreakpointWidths, useThemeBreakpoints } from '../useTheme';
import { t } from '@/i18n';

/**
 * Breakpoints tab for global settings
 * Each narrow breakpoint has a largest width; the smallest widths follow from them
 */
export function BreakpointsTab() {
  const updateThemeSettings = useGlobalSettingsStore((state) => state.updateThemeSettings);
  const breakpoints = useThemeBreakpoints();
  const widths = useBreakpointWidths();

  const save = (next: BreakpointWidths) => {
    updateThemeSettings({ breakpoints: themeBreakpoints(next) }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : t('Failed to save the breakpoints'));
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {t('Customize breakpoint widths for responsive design.')}
        </p>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => save(DEFAULT_BREAKPOINT_WIDTHS)}>
          <RotateCcw className="h-3 w-3 mr-1" />
          {t('Reset')}
        </Button>
      </div>

      {breakpoints.map(({ id, label, minWidth }) => (
        <div key={id} className="p-3 rounded-lg border bg-muted/30 space-y-2">
          <Label className="font-medium text-sm">{label}</Label>
          {id === 'desktop' ? (
            <p className="text-xs text-muted-foreground font-mono">{t('≥ {{minWidth}}px', { minWidth })}</p>
          ) : (
            <WidthField
              key={widths[id]}
              id={id}
              label={t('{{label}} max width', { label: label })}
              minWidth={minWidth}
              width={widths[id]}
              onCommit={(width) => save({ ...widths, [id]: width })}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** Saved on leaving the field, so that a half typed number is not checked */
function WidthField({ id, label, minWidth, width, onCommit }: {
  id: NarrowBreakpointId;
  label: string;
  minWidth: number;
  width: number;
  onCommit: (width: number) => void;
}) {
  const [draft, setDraft] = useState(String(width));
  const commit = () => {
    const next = Number(draft);
    if (next !== width) onCommit(next);
    setDraft(String(width));
  };

  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
      <span>{t('{{minWidth}}px –', { minWidth })}</span>
      <Input
        id={`breakpoint-${id}`}
        aria-label={label}
        type="number"
        className="h-8 w-24"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      <span>{t('px')}</span>
    </div>
  );
}
