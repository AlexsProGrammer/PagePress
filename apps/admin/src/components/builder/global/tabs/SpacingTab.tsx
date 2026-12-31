// PagePress v0.0.10 - 2025-12-04
// Global spacing settings tab

import { RotateCcw } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { DEFAULT_THEME, spaceVariable } from '@pagepress/types';
import { useGlobalSettingsStore } from '../globalSettingsStore';
import { t } from '@/i18n';

/**
 * Spacing tab for global settings
 * Manages base spacing unit and scale
 */
export function SpacingTab() {
  const { themeSettings, updateThemeSettings } = useGlobalSettingsStore();
  const spacing = themeSettings?.spacing || { base: 4, scale: [] };

  /**
   * Update spacing configuration
   */
  const updateSpacing = (field: 'base' | 'scale', value: number | number[]) => {
    updateThemeSettings({
      spacing: { ...spacing, [field]: value },
    });
  };

  /**
   * Reset to default spacing
   */
  const resetToDefaults = () => {
    updateThemeSettings({ spacing: DEFAULT_THEME.spacing });
  };

  /**
   * Generate spacing values based on scale
   */
  const getSpacingValues = () => {
    return spacing.scale.map((multiplier) => ({
      multiplier,
      value: spacing.base * multiplier,
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {t('Configure your spacing scale for consistent layouts.')}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          onClick={resetToDefaults}
        >
          <RotateCcw className="h-3 w-3 mr-1" />
          {t('Reset')}
        </Button>
      </div>

      {/* Base Unit */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-medium">{t('Base Unit')}</Label>
          <span className="text-sm text-muted-foreground font-mono">
            {t('{{base}}px', { base: spacing.base })}
          </span>
        </div>
        <Slider
          value={[spacing.base]}
          min={2}
          max={8}
          step={1}
          onValueChange={([value]) => updateSpacing('base', value)}
        />
        <p className="text-xs text-muted-foreground">
          {t('The base unit is multiplied by scale values to create your spacing system.')}
        </p>
      </div>

      {/* Scale Preview */}
      <div className="space-y-3">
        <Label className="text-sm font-medium">{t('Spacing Scale')}</Label>
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-muted/50">
                <th className="px-3 py-2 text-left font-medium">{t('Multiplier')}</th>
                <th className="px-3 py-2 text-left font-medium">{t('Value')}</th>
                <th className="px-3 py-2 text-left font-medium">{t('Preview')}</th>
              </tr>
            </thead>
            <tbody>
              {getSpacingValues().map(({ multiplier, value }) => (
                <tr key={multiplier} className="border-t">
                  <td className="px-3 py-2 font-mono">{multiplier}×</td>
                  <td className="px-3 py-2 font-mono">{t('{{value}}px', { value })}</td>
                  <td className="px-3 py-2">
                    <div
                      className="h-4 bg-primary/50 rounded"
                      style={{ width: `${Math.min(100, value * 2)}px` }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom Scale Input */}
      <div className="space-y-3">
        <Label className="text-sm font-medium">{t('Custom Scale')}</Label>
        <Input aria-label={t('Custom Scale')}
          className="h-9 text-sm font-mono"
          value={spacing.scale.join(', ')}
          onChange={(e) => {
            const values = e.target.value
              .split(',')
              .map((v) => parseFloat(v.trim()))
              .filter((v) => !isNaN(v));
            if (values.length > 0) {
              updateSpacing('scale', values);
            }
          }}
          placeholder="0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16"
        />
        <p className="text-xs text-muted-foreground">
          {t('Enter comma-separated multipliers for your spacing scale.')}
        </p>
      </div>

      {/* Quick Reference */}
      <div className="p-3 rounded-lg bg-muted/50 space-y-2">
        <Label className="text-xs font-medium">{t('CSS Custom Properties')}</Label>
        <div className="text-xs text-muted-foreground font-mono space-y-1">
          {getSpacingValues().slice(0, 6).map(({ multiplier, value }) => (
            <div key={multiplier}>
              {spaceVariable(multiplier)}{t(': {{value}}px;', { value })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
