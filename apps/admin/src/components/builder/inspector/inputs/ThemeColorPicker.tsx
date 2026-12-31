// PagePress v0.0.31 - 2026-12-30
// Colour picker with the theme colours first. Choosing one stores a reference to it,
// so that a later change of the theme reaches the element

import { Link2 } from 'lucide-react';
import { HexColorPicker } from 'react-colorful';
import { colorRef, referencedColor } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { useTheme } from '../../global/useTheme';
import { t } from '@/i18n';

interface ThemeColorPickerProps {
  color: string | undefined;
  onChange: (color: string) => void;
}

export function ThemeColorPicker({ color, onChange }: ThemeColorPickerProps) {
  const { colors } = useTheme();
  const linkedId = referencedColor(color);
  const linked = colors.find((c) => c.id === linkedId);
  // The colour field needs the colour itself, not the reference
  const shown = linkedId ? linked?.value : color;

  return (
    <div className="space-y-2">
      <div className="flex max-w-50 flex-wrap gap-1" role="group" aria-label={t('Theme colors')}>
        {colors.map((c) => (
          <button
            key={c.id}
            type="button"
            title={c.name}
            aria-label={t('Theme color {{name}}', { name: c.name })}
            aria-pressed={c.id === linkedId}
            className={cn('h-6 w-6 rounded border shadow-sm', c.id === linkedId && 'ring-2 ring-blue-500')}
            style={{ backgroundColor: c.value }}
            onClick={() => onChange(colorRef(c.id))}
          />
        ))}
      </div>
      {linkedId && (
        <p className="flex items-center gap-1 text-xs text-blue-600">
          <Link2 className="h-3 w-3" />
          {t('Linked to')}{' '}{linked?.name ?? t('a removed color')}
        </p>
      )}
      <HexColorPicker color={shown?.startsWith('#') ? shown : '#000000'} onChange={onChange} />
    </div>
  );
}
