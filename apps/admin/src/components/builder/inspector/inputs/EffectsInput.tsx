// Blend modes, clip path, aspect ratio and the grid area of an element

import { BLEND_MODES, type EffectSettings } from '@pagepress/types';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { t } from '@/i18n';

const SELECT = 'h-8 w-full rounded-md border bg-background px-2 text-sm';

export function EffectsInput({ value, onChange }: { value: Partial<EffectSettings>; onChange: (next: Partial<EffectSettings>) => void }) {
  const set = (key: keyof EffectSettings, next: string) => onChange({ ...value, [key]: next });
  const blend = (key: 'mixBlendMode' | 'backgroundBlendMode', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`effect-${key}`} className="text-xs">{label}</Label>
      <select id={`effect-${key}`} className={SELECT} value={value[key] ?? ''} onChange={(e) => set(key, e.target.value)}>
        <option value="">{t('Default')}</option>
        {BLEND_MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
      </select>
    </div>
  );
  const text = (key: 'clipPath' | 'aspectRatio' | 'gridArea', label: string, placeholder: string) => (
    <div className="space-y-1">
      <Label htmlFor={`effect-${key}`} className="text-xs">{label}</Label>
      <Input id={`effect-${key}`} className="h-8 text-sm" value={value[key] ?? ''} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} />
    </div>
  );

  return (
    <div className="space-y-2">
      {blend('mixBlendMode', t('Blend mode'))}
      {blend('backgroundBlendMode', t('Background blend mode'))}
      {text('clipPath', t('Clip path'), 'polygon(0 0, 100% 0, 100% 80%, 0 100%)')}
      {text('aspectRatio', t('Aspect ratio'), '16 / 9')}
      {text('gridArea', t('Grid area'), t('The name of an area of the grid around it'))}
    </div>
  );
}
