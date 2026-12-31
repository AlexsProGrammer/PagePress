// PagePress v0.0.7 - 2025-12-04
// Background Settings Tab Component

import { useCallback } from 'react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { ThemeColorPicker } from '../inputs/ThemeColorPicker';
import { Image } from 'lucide-react';
import { SettingsFieldWrapper } from '../SettingsFieldWrapper';
import type { BackgroundSettings, BackgroundImageSettings, BackgroundOverlaySettings } from '../styles/types';
import type { StyleSourceResult } from '../sidebar/types';
import { GradientInput, defaultGradient } from '../inputs/GradientInput';
import { generateGradientCSS } from '@pagepress/types';
import { t } from '@/i18n';

interface BackgroundSettingsTabProps {
  value: Partial<BackgroundSettings>;
  onChange: (value: Partial<BackgroundSettings>) => void;
  getStyleSource?: (path: string) => StyleSourceResult;
  className?: string;
}

/**
 * Default background settings
 */
export const defaultBackgroundSettings: BackgroundSettings = {
  type: 'none',
};

/**
 * Background type options
 */
const backgroundTypeOptions: { value: BackgroundSettings['type']; label: string }[] = [
  { value: 'none', label: t('None') },
  { value: 'color', label: t('Color') },
  { value: 'gradient', label: t('Gradient') },
  { value: 'image', label: t('Image') },
  { value: 'video', label: t('Video') },
];

/**
 * Background size options
 */
const backgroundSizeOptions: { value: BackgroundImageSettings['size']; label: string }[] = [
  { value: 'cover', label: t('Cover') },
  { value: 'contain', label: t('Contain') },
  { value: 'auto', label: t('Auto') },
  { value: 'custom', label: t('Custom') },
];

/**
 * Background position options
 */
const backgroundPositionOptions: { value: BackgroundImageSettings['position']; label: string }[] = [
  { value: 'center', label: t('Center') },
  { value: 'top', label: t('Top') },
  { value: 'bottom', label: t('Bottom') },
  { value: 'left', label: t('Left') },
  { value: 'right', label: t('Right') },
  { value: 'top-left', label: t('Top Left') },
  { value: 'top-right', label: t('Top Right') },
  { value: 'bottom-left', label: t('Bottom Left') },
  { value: 'bottom-right', label: t('Bottom Right') },
  { value: 'custom', label: t('Custom') },
];

/**
 * Background repeat options
 */
const backgroundRepeatOptions: { value: BackgroundImageSettings['repeat']; label: string }[] = [
  { value: 'no-repeat', label: t('No Repeat') },
  { value: 'repeat', label: t('Repeat') },
  { value: 'repeat-x', label: t('Repeat X') },
  { value: 'repeat-y', label: t('Repeat Y') },
];

/**
 * Background attachment options
 */
const backgroundAttachmentOptions: { value: BackgroundImageSettings['attachment']; label: string }[] = [
  { value: 'scroll', label: t('Scroll') },
  { value: 'fixed', label: t('Fixed') },
  { value: 'local', label: t('Local') },
];

/**
 * Background Settings Tab - Color, gradient, image, video, overlay
 */
export function BackgroundSettingsTab({ value, onChange, getStyleSource, className }: BackgroundSettingsTabProps) {
  // Helper to get source flags
  const getSourceFlags = useCallback((path: string) => {
    if (!getStyleSource) return {};
    const { source, isResponsive } = getStyleSource(path);
    return {
      isModified: source === 'user',
      isClassInherited: source === 'class',
      isGlobalInherited: source === 'global',
      isResponsiveOverride: isResponsive,
    };
  }, [getStyleSource]);

  // Handle type change
  const handleTypeChange = useCallback(
    (type: BackgroundSettings['type']) => {
      const newValue: Partial<BackgroundSettings> = { type };

      // Initialize defaults based on type
      if (type === 'color' && !value.color) {
        newValue.color = '#ffffff';
      } else if (type === 'gradient' && !value.gradient) {
        newValue.gradient = defaultGradient;
      } else if (type === 'image' && !value.image) {
        newValue.image = {
          url: '',
          size: 'cover',
          position: 'center',
          repeat: 'no-repeat',
          attachment: 'scroll',
        };
      } else if (type === 'video' && !value.video) {
        newValue.video = {
          url: '',
          loop: true,
          muted: true,
        };
      }

      onChange({ ...value, ...newValue });
    },
    [value, onChange]
  );

  // Handle image settings change
  const handleImageChange = useCallback(
    (updates: Partial<BackgroundImageSettings>) => {
      onChange({
        ...value,
        image: { ...(value.image || {}), ...updates } as BackgroundImageSettings,
      });
    },
    [value, onChange]
  );

  // Handle overlay change
  const handleOverlayChange = useCallback(
    (updates: Partial<BackgroundOverlaySettings>) => {
      onChange({
        ...value,
        overlay: { ...(value.overlay || { enabled: false, type: 'color' }), ...updates } as BackgroundOverlaySettings,
      });
    },
    [value, onChange]
  );

  // Get preview style
  const getPreviewStyle = (): React.CSSProperties => {
    switch (value.type) {
      case 'color':
        return { backgroundColor: value.color };
      case 'gradient':
        return value.gradient ? { backgroundImage: generateGradientCSS(value.gradient) } : {};
      case 'image':
        return value.image?.url
          ? {
            backgroundImage: `url(${value.image.url})`,
            backgroundSize: value.image.size === 'custom'
              ? `${value.image.customWidth || 'auto'} ${value.image.customHeight || 'auto'}`
              : value.image.size,
            backgroundPosition: value.image.position === 'custom'
              ? `${value.image.customX || '50%'} ${value.image.customY || '50%'}`
              : value.image.position?.replace('-', ' '),
            backgroundRepeat: value.image.repeat,
          }
          : {};
      default:
        return {};
    }
  };

  const handleReset = useCallback((field: string) => {
    onChange({ ...value, [field]: undefined });
  }, [value, onChange]);

  return (
    <div className={cn('space-y-4', className)}>
      {/* Preview */}
      <div
        className="h-20 rounded-md border flex items-center justify-center text-xs text-muted-foreground"
        style={{
          ...getPreviewStyle(),
          backgroundBlendMode: 'normal',
        }}
      >
        {value.type === 'none' && t('No Background')}
        {value.type === 'video' && t('Video Background')}
      </div>

      {/* Type selector */}
      <SettingsFieldWrapper
        fieldName="type"
        {...getSourceFlags('background.type')}
        defaultValue="none"
        currentValue={value.type}
        onReset={() => handleReset('type')}
        label={t('Background Type')}
      >
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">{t('Background Type')}</Label>
          <Select
            value={value.type || 'none'}
            onValueChange={(val) => handleTypeChange(val as BackgroundSettings['type'])}
          >
            <SelectTrigger aria-label={t('Background Type')} className="h-8">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {backgroundTypeOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </SettingsFieldWrapper>

      {/* Color picker */}
      {value.type === 'color' && (
        <SettingsFieldWrapper
          fieldName="color"
          {...getSourceFlags('background.color')}
          defaultValue="#ffffff"
          currentValue={value.color}
          onReset={() => handleReset('color')}
          label={t('Background Color')}
        >
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">{t('Background Color')}</Label>
            <Popover>
              <PopoverTrigger asChild>
                <button className="w-full h-8 rounded border flex items-center gap-2 px-2">
                  <div
                    className="w-5 h-5 rounded border"
                    style={{ backgroundColor: value.color || '#ffffff' }}
                  />
                  <span className="text-xs flex-1 text-left">{value.color || '#ffffff'}</span>
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-3" align="start">
                <ThemeColorPicker
                  color={value.color || '#ffffff'}
                  onChange={(color) => onChange({ ...value, color })}
                />
                <Input
                  value={value.color || '#ffffff'}
                  onChange={(e) => onChange({ ...value, color: e.target.value })}
                  className="mt-2 h-8 text-xs"
                />
              </PopoverContent>
            </Popover>
          </div>
        </SettingsFieldWrapper>
      )}

      {/* Gradient editor */}
      {value.type === 'gradient' && (
        <SettingsFieldWrapper
          fieldName="gradient"
          {...getSourceFlags('background.gradient')}
          defaultValue={defaultGradient}
          currentValue={value.gradient}
          onReset={() => handleReset('gradient')}
          label={t('Gradient')}
        >
          <GradientInput
            value={value.gradient || defaultGradient}
            onChange={(gradient) => onChange({ ...value, gradient })}
          />
        </SettingsFieldWrapper>
      )}

      {/* Image settings */}
      {value.type === 'image' && (
        <Accordion type="multiple" defaultValue={['image-url', 'image-settings']} className="space-y-1">
          <AccordionItem value="image-url" className="border rounded-md px-3">
            <AccordionTrigger className="py-2 text-sm font-medium hover:no-underline">
              {t('Image Source')}
            </AccordionTrigger>
            <AccordionContent className="pb-3 space-y-3">
              <SettingsFieldWrapper
                fieldName="image.url"
                {...getSourceFlags('background.image.url')}
                defaultValue=""
                currentValue={value.image?.url}
                onReset={() => handleImageChange({ url: '' })}
                label={t('Image URL')}
              >
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{t('Image URL')}</Label>
                  <div className="flex gap-2">
                    <Input aria-label={t('Image URL')}
                      value={value.image?.url || ''}
                      onChange={(e) => handleImageChange({ url: e.target.value })}
                      placeholder="https://..."
                      className="h-8 text-xs flex-1"
                    />
                    <Button variant="outline" size="sm" className="h-8 px-2">
                      <Image className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </SettingsFieldWrapper>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="image-settings" className="border rounded-md px-3">
            <AccordionTrigger className="py-2 text-sm font-medium hover:no-underline">
              {t('Image Settings')}
            </AccordionTrigger>
            <AccordionContent className="pb-3 space-y-3">
              {/* Size */}
              <SettingsFieldWrapper
                fieldName="image.size"
                {...getSourceFlags('background.image.size')}
                defaultValue="cover"
                currentValue={value.image?.size}
                onReset={() => handleImageChange({ size: 'cover' })}
                label={t('Size')}
              >
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{t('Size')}</Label>
                  <Select
                    value={value.image?.size || 'cover'}
                    onValueChange={(val) => handleImageChange({ size: val as BackgroundImageSettings['size'] })}
                  >
                    <SelectTrigger aria-label={t('Size')} className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {backgroundSizeOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {value.image?.size === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">{t('Width')}</Label>
                        <Input aria-label={t('Width')}
                          value={value.image.customWidth || ''}
                          onChange={(e) => handleImageChange({ customWidth: e.target.value })}
                          placeholder="auto"
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">{t('Height')}</Label>
                        <Input aria-label={t('Height')}
                          value={value.image.customHeight || ''}
                          onChange={(e) => handleImageChange({ customHeight: e.target.value })}
                          placeholder="auto"
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </SettingsFieldWrapper>

              {/* Position */}
              <SettingsFieldWrapper
                fieldName="image.position"
                {...getSourceFlags('background.image.position')}
                defaultValue="center"
                currentValue={value.image?.position}
                onReset={() => handleImageChange({ position: 'center' })}
                label={t('Position')}
              >
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{t('Position')}</Label>
                  <Select
                    value={value.image?.position || 'center'}
                    onValueChange={(val) => handleImageChange({ position: val as BackgroundImageSettings['position'] })}
                  >
                    <SelectTrigger aria-label={t('Position')} className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {backgroundPositionOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {value.image?.position === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">X</Label>
                        <Input aria-label="X"
                          value={value.image.customX || ''}
                          onChange={(e) => handleImageChange({ customX: e.target.value })}
                          placeholder="50%"
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Y</Label>
                        <Input aria-label="Y"
                          value={value.image.customY || ''}
                          onChange={(e) => handleImageChange({ customY: e.target.value })}
                          placeholder="50%"
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </SettingsFieldWrapper>

              {/* Repeat */}
              <SettingsFieldWrapper
                fieldName="image.repeat"
                {...getSourceFlags('background.image.repeat')}
                defaultValue="no-repeat"
                currentValue={value.image?.repeat}
                onReset={() => handleImageChange({ repeat: 'no-repeat' })}
                label={t('Repeat')}
              >
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{t('Repeat')}</Label>
                  <Select
                    value={value.image?.repeat || 'no-repeat'}
                    onValueChange={(val) => handleImageChange({ repeat: val as BackgroundImageSettings['repeat'] })}
                  >
                    <SelectTrigger aria-label={t('Repeat')} className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {backgroundRepeatOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </SettingsFieldWrapper>

              {/* Attachment */}
              <SettingsFieldWrapper
                fieldName="image.attachment"
                {...getSourceFlags('background.image.attachment')}
                defaultValue="scroll"
                currentValue={value.image?.attachment}
                onReset={() => handleImageChange({ attachment: 'scroll' })}
                label={t('Attachment')}
              >
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{t('Attachment')}</Label>
                  <Select
                    value={value.image?.attachment || 'scroll'}
                    onValueChange={(val) => handleImageChange({ attachment: val as BackgroundImageSettings['attachment'] })}
                  >
                    <SelectTrigger aria-label={t('Attachment')} className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {backgroundAttachmentOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </SettingsFieldWrapper>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      {/* Video settings */}
      {value.type === 'video' && (
        <div className="space-y-3">
          <SettingsFieldWrapper
            fieldName="video.url"
            {...getSourceFlags('background.video.url')}
            defaultValue=""
            currentValue={value.video?.url}
            onReset={() => onChange({ ...value, video: { ...value.video, url: '' } })}
            label={t('Video URL')}
          >
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">{t('Video URL')}</Label>
              <Input aria-label={t('Video URL')}
                value={value.video?.url || ''}
                onChange={(e) => onChange({ ...value, video: { ...value.video, url: e.target.value } })}
                placeholder="https://..."
                className="h-8 text-xs"
              />
            </div>
          </SettingsFieldWrapper>

          <SettingsFieldWrapper
            fieldName="video.posterImage"
            {...getSourceFlags('background.video.posterImage')}
            defaultValue=""
            currentValue={value.video?.posterImage}
            onReset={() => onChange({ ...value, video: { ...value.video, url: value.video?.url || '', posterImage: '' } })}
            label={t('Poster Image')}
          >
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">{t('Poster Image')}</Label>
              <Input aria-label={t('Poster Image')}
                value={value.video?.posterImage || ''}
                onChange={(e) => onChange({ ...value, video: { ...value.video, url: value.video?.url || '', posterImage: e.target.value } })}
                placeholder="https://..."
                className="h-8 text-xs"
              />
            </div>
          </SettingsFieldWrapper>

          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={value.video?.loop ?? true}
                onChange={(e) => onChange({ ...value, video: { ...value.video, url: value.video?.url || '', loop: e.target.checked } })}
              />
              {t('Loop')}
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={value.video?.muted ?? true}
                onChange={(e) => onChange({ ...value, video: { ...value.video, url: value.video?.url || '', muted: e.target.checked } })}
              />
              {t('Muted')}
            </label>
          </div>
        </div>
      )}

      {/* Overlay (for image and video) */}
      {(value.type === 'image' || value.type === 'video') && (
        <div className="space-y-3 pt-3 border-t">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium">{t('Overlay')}</Label>
            <button
              role="switch"
              aria-checked={value.overlay?.enabled ?? false}
              onClick={() => handleOverlayChange({ enabled: !value.overlay?.enabled })}
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors',
                value.overlay?.enabled ? 'bg-blue-600' : 'bg-gray-200 dark:bg-gray-700'
              )}
            >
              <span
                className={cn(
                  'pointer-events-none block h-4 w-4 rounded-full bg-white shadow-lg ring-0 transition-transform',
                  value.overlay?.enabled ? 'translate-x-4' : 'translate-x-0'
                )}
              />
            </button>
          </div>

          {value.overlay?.enabled && (
            <>
              <SettingsFieldWrapper
                fieldName="overlay.type"
                {...getSourceFlags('background.overlay.type')}
                defaultValue="color"
                currentValue={value.overlay.type}
                onReset={() => handleOverlayChange({ type: 'color' })}
                label={t('Overlay Type')}
              >
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">{t('Overlay Type')}</Label>
                  <Select
                    value={value.overlay.type || 'color'}
                    onValueChange={(val) => handleOverlayChange({ type: val as 'color' | 'gradient' })}
                  >
                    <SelectTrigger aria-label={t('Overlay Type')} className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="color">{t('Color')}</SelectItem>
                      <SelectItem value="gradient">{t('Gradient')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </SettingsFieldWrapper>

              {value.overlay.type === 'color' && (
                <>
                  <SettingsFieldWrapper
                    fieldName="overlay.color"
                    {...getSourceFlags('background.overlay.color')}
                    defaultValue="#000000"
                    currentValue={value.overlay.color}
                    onReset={() => handleOverlayChange({ color: '#000000' })}
                    label={t('Color')}
                  >
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">{t('Color')}</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <button className="w-full h-8 rounded border flex items-center gap-2 px-2">
                            <div
                              className="w-5 h-5 rounded border"
                              style={{ backgroundColor: value.overlay.color || '#000000' }}
                            />
                            <span className="text-xs flex-1 text-left">{value.overlay.color || '#000000'}</span>
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-3" align="start">
                          <ThemeColorPicker
                            color={value.overlay.color || '#000000'}
                            onChange={(color) => handleOverlayChange({ color })}
                          />
                          <Input
                            value={value.overlay.color || '#000000'}
                            onChange={(e) => handleOverlayChange({ color: e.target.value })}
                            className="mt-2 h-8 text-xs"
                          />
                        </PopoverContent>
                      </Popover>
                    </div>
                  </SettingsFieldWrapper>

                  <SettingsFieldWrapper
                    fieldName="overlay.opacity"
                    {...getSourceFlags('background.overlay.opacity')}
                    defaultValue={50}
                    currentValue={value.overlay.opacity}
                    onReset={() => handleOverlayChange({ opacity: 50 })}
                    label={t('Opacity')}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs text-muted-foreground">{t('Opacity')}</Label>
                        <span className="text-xs text-muted-foreground">{(value.overlay.opacity ?? 50)}%</span>
                      </div>
                      <Slider
                        value={[value.overlay.opacity ?? 50]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={([val]) => handleOverlayChange({ opacity: val })}
                      />
                    </div>
                  </SettingsFieldWrapper>
                </>
              )}

              {value.overlay.type === 'gradient' && (
                <SettingsFieldWrapper
                  fieldName="overlay.gradient"
                  {...getSourceFlags('background.overlay.gradient')}
                  defaultValue={defaultGradient}
                  currentValue={value.overlay.gradient}
                  onReset={() => handleOverlayChange({ gradient: defaultGradient })}
                  label={t('Gradient')}
                >
                  <GradientInput
                    value={value.overlay.gradient || defaultGradient}
                    onChange={(gradient) => handleOverlayChange({ gradient })}
                  />
                </SettingsFieldWrapper>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
