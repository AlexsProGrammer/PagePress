// PagePress v0.0.31 - 2026-12-30
// The theme's spacing steps. Choosing one stores a reference to it

import { spaceVariable } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { useTheme } from '../../global/useTheme';
import { t } from '@/i18n';

interface ThemeSpacingProps {
  value: string;
  onChange: (value: string) => void;
}

export function ThemeSpacing({ value, onChange }: ThemeSpacingProps) {
  const { spacing } = useTheme();

  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={t('Theme spacing')}>
      {spacing.scale.map((multiplier) => {
        const reference = `var(${spaceVariable(multiplier)})`;
        return (
          <button
            key={multiplier}
            type="button"
            aria-pressed={value === reference}
            title={t('Theme spacing {{multiplier}}×', { multiplier: multiplier })}
            className={cn(
              'rounded border px-1 text-[10px] text-muted-foreground hover:bg-muted',
              value === reference && 'border-blue-500 text-blue-600',
            )}
            onClick={() => onChange(reference)}
          >
            {spacing.base * multiplier}
          </button>
        );
      })}
    </div>
  );
}
