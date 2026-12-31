// PagePress v0.0.10 - 2025-12-04
// Global element defaults tab

import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { ThemeColorPicker } from '../../inspector/inputs/ThemeColorPicker';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useGlobalSettingsStore } from '../globalSettingsStore';
import type { GlobalElementDefaults } from '../types';
import { t } from '@/i18n';

/**
 * Color input helper component
 */
function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <button
              className="w-9 h-9 rounded-md border shadow-sm"
              style={{ backgroundColor: value }}
            />
          </PopoverTrigger>
          <PopoverContent className="w-auto p-3" align="start">
            <ThemeColorPicker color={value} onChange={onChange} />
            <Input
              className="mt-2 h-8 text-xs font-mono"
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
          </PopoverContent>
        </Popover>
        <Input
          className="flex-1 h-9 text-sm font-mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

/**
 * Elements tab for global settings
 * Set default styles for buttons, links, containers, and forms
 */
export function ElementsTab() {
  const { themeSettings, updateThemeSettings } = useGlobalSettingsStore();
  const elements = themeSettings?.elements;

  /**
   * Update an element property
   */
  const updateElement = (
    element: keyof GlobalElementDefaults,
    property: string,
    value: string
  ) => {
    if (!elements) return;

    const updated = {
      ...elements,
      [element]: {
        ...elements[element],
        [property]: value,
      },
    };
    updateThemeSettings({ elements: updated });
  };

  if (!elements) {
    return <div className="text-sm text-muted-foreground">{t('Loading...')}</div>;
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {t('Set default styles for common elements. These will be applied globally.')}
      </p>

      <Accordion type="multiple" defaultValue={['button', 'link']}>
        {/* Button Defaults */}
        <AccordionItem value="button">
          <AccordionTrigger className="text-sm py-2">{t('Buttons')}</AccordionTrigger>
          <AccordionContent>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Padding')}</Label>
                <Input aria-label={t('Padding')}
                  className="h-9"
                  value={elements.button.padding}
                  onChange={(e) =>
                    updateElement('button', 'padding', e.target.value)
                  }
                  placeholder={t('0 16px')}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Border Radius')}</Label>
                <Input aria-label={t('Border Radius')}
                  className="h-9"
                  value={elements.button.borderRadius}
                  onChange={(e) =>
                    updateElement('button', 'borderRadius', e.target.value)
                  }
                  placeholder="6px"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Font Size')}</Label>
                <Input aria-label={t('Font Size')}
                  className="h-9"
                  value={elements.button.fontSize}
                  onChange={(e) =>
                    updateElement('button', 'fontSize', e.target.value)
                  }
                  placeholder="16px"
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Link Defaults */}
        <AccordionItem value="link">
          <AccordionTrigger className="text-sm py-2">{t('Links')}</AccordionTrigger>
          <AccordionContent>
            <div className="space-y-3 pt-2">
              <ColorInput
                label={t('Link Color')}
                value={elements.link.color}
                onChange={(value) => updateElement('link', 'color', value)}
              />
              <ColorInput
                label={t('Hover Color')}
                value={elements.link.hoverColor}
                onChange={(value) => updateElement('link', 'hoverColor', value)}
              />
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Text Decoration')}</Label>
                <Input aria-label={t('Text Decoration')}
                  className="h-9"
                  value={elements.link.textDecoration}
                  onChange={(e) =>
                    updateElement('link', 'textDecoration', e.target.value)
                  }
                  placeholder={t('none, underline')}
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Container Defaults */}
        <AccordionItem value="container">
          <AccordionTrigger className="text-sm py-2">
            {t('Containers')}
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Max Width')}</Label>
                <Input aria-label={t('Max Width')}
                  className="h-9"
                  value={elements.container.maxWidth}
                  onChange={(e) =>
                    updateElement('container', 'maxWidth', e.target.value)
                  }
                  placeholder="1200px"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Default Padding')}</Label>
                <Input aria-label={t('Default Padding')}
                  className="h-9"
                  value={elements.container.padding}
                  onChange={(e) =>
                    updateElement('container', 'padding', e.target.value)
                  }
                  placeholder="16px"
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Form Defaults */}
        <AccordionItem value="form">
          <AccordionTrigger className="text-sm py-2">
            {t('Form Inputs')}
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Input Padding')}</Label>
                <Input aria-label={t('Input Padding')}
                  className="h-9"
                  value={elements.form.inputPadding}
                  onChange={(e) =>
                    updateElement('form', 'inputPadding', e.target.value)
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{t('Input Border Radius')}</Label>
                <Input aria-label={t('Input Border Radius')}
                  className="h-9"
                  value={elements.form.inputBorderRadius}
                  onChange={(e) =>
                    updateElement('form', 'inputBorderRadius', e.target.value)
                  }
                />
              </div>
              <ColorInput
                label={t('Border Color')}
                value={elements.form.inputBorderColor}
                onChange={(value) =>
                  updateElement('form', 'inputBorderColor', value)
                }
              />
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
