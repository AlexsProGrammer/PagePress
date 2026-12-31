// PagePress v0.0.16 - 2026-02-28
// Heading component settings panel with ElementSettingsSidebar

import { useNode } from '@craftjs/core';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RichTextEditor } from '../editor';
import { ElementSettingsSidebar } from '../inspector/sidebar';
import { SettingsFieldWrapper } from '../inspector/SettingsFieldWrapper';
import { useModifiedProps } from '../hooks';
import { DynamicTagButton } from '../dynamic/DynamicTagButton';
import type { DynamicBinding, DynamicBindings } from '../dynamic/types';
import { useTheme } from '../global/useTheme';
import type { HeadingProps } from '../types';
import type { AdvancedStyling } from '../inspector/styles/types';

// Extended props with our new fontSizeModified flag
interface ExtendedHeadingProps extends HeadingProps {
  fontSizeModified?: boolean;
  _modifiedProps?: string[];
  advancedStyling?: AdvancedStyling;
  htmlContent?: string;
  dynamicBindings?: DynamicBindings;
}

/**
 * Content-specific settings for Heading
 */
function HeadingContentSettings({
  props,
  setProp,
}: {
  props: ExtendedHeadingProps;
  setProp: (cb: (props: ExtendedHeadingProps) => void) => void;
}) {
  const { isModified, resetProp, setModifiedProp } = useModifiedProps();

  const textBinding = props.dynamicBindings?.text;
  const hasDynamicText = !!textBinding;

  const handleTextBindingChange = (binding: DynamicBinding | undefined) => {
    setProp((p) => {
      if (!p.dynamicBindings) p.dynamicBindings = {};
      if (binding) {
        p.dynamicBindings.text = binding;
      } else {
        delete p.dynamicBindings.text;
      }
    });
  };

  // Get the current displayed font size (either user-set or the theme's for the level)
  const { headingSizes } = useTheme().typography;
  const themeSize = (level: number) => headingSizes[`h${level}` as keyof typeof headingSizes].desktop;
  const currentFontSize = props.fontSizeModified && props.fontSize !== undefined
    ? `${props.fontSize}px`
    : themeSize(props.level || 2);

  // Default values for reset
  const defaults = {
    text: 'Heading',
    level: 2,
    linkUrl: '',
    linkTarget: '_self',
    className: '',
  };

  return (
    <div className="space-y-4">
      {/* Text */}
      <SettingsFieldWrapper
        fieldName="text"
        isModified={isModified('text')}
        defaultValue={defaults.text}
        currentValue={props.text}
        onReset={resetProp}
        label="Text"
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Text</Label>
            <DynamicTagButton
              binding={textBinding}
              onBindingChange={handleTextBindingChange}
              valueTypeFilter={['text']}
            />
          </div>
          {hasDynamicText ? (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Bound to <span className="font-mono font-medium">{textBinding.field}</span>
              </p>
              {textBinding.fallback && (
                <p className="text-[10px] text-muted-foreground mt-1">
                  Fallback: {textBinding.fallback}
                </p>
              )}
            </div>
          ) : (
            <RichTextEditor
              autoFocus={false}
              content={props.htmlContent || props.text || ''}
              onChange={(html) => {
                const tempDiv = document.createElement('div');
                tempDiv.innerHTML = html;
                const plainText = tempDiv.textContent || '';

                setModifiedProp('text', plainText);
                setProp((p) => {
                  p.htmlContent = html;
                });
              }}
              placeholder="Enter heading text..."
              minimalMode={true}
              className="min-h-[60px] border rounded-md p-2 text-sm"
            />
          )}
        </div>
      </SettingsFieldWrapper>

      {/* Heading Level */}
      <SettingsFieldWrapper
        fieldName="level"
        isModified={isModified('level')}
        defaultValue={defaults.level}
        currentValue={props.level}
        onReset={(field, val) => {
          resetProp(field, val);
          // The size follows the theme again
          setProp((p) => {
            p.fontSizeModified = false;
            delete p.fontSize;
          });
        }}
        label="Heading Level"
      >
        <div className="space-y-2">
          <Label className="text-xs">Heading Level</Label>
          <Select
            value={String(props.level || 2)}
            onValueChange={(value) => {
              const newLevel = Number(value) as HeadingProps['level'];
              setModifiedProp('level', newLevel);

              // The new level has its size from the theme, so a size of its own is removed
              setProp((p) => {
                p.fontSizeModified = false;
                delete p.fontSize;
                delete p.advancedStyling?.typography?.fontSize;
              });
            }}
          >
            <SelectTrigger aria-label="Heading Level">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">H1 - {themeSize(1)}</SelectItem>
              <SelectItem value="2">H2 - {themeSize(2)}</SelectItem>
              <SelectItem value="3">H3 - {themeSize(3)}</SelectItem>
              <SelectItem value="4">H4 - {themeSize(4)}</SelectItem>
              <SelectItem value="5">H5 - {themeSize(5)}</SelectItem>
              <SelectItem value="6">H6 - {themeSize(6)}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[10px] text-muted-foreground">
            Current size: {currentFontSize}
            {props.fontSizeModified && ' (customized)'}
          </p>
        </div>
      </SettingsFieldWrapper>

      {/* Link URL */}
      <SettingsFieldWrapper
        fieldName="linkUrl"
        isModified={isModified('linkUrl')}
        defaultValue={defaults.linkUrl}
        currentValue={props.linkUrl}
        onReset={resetProp}
        label="Link URL"
      >
        <div className="space-y-2">
          <Label className="text-xs">Link URL (optional)</Label>
          <Input aria-label="Link URL (optional)"
            value={props.linkUrl || ''}
            onChange={(e) => setModifiedProp('linkUrl', e.target.value)}
            placeholder="https://example.com"
          />
        </div>
      </SettingsFieldWrapper>

      {/* Link Target */}
      {props.linkUrl && (
        <SettingsFieldWrapper
          fieldName="linkTarget"
          isModified={isModified('linkTarget')}
          defaultValue={defaults.linkTarget}
          currentValue={props.linkTarget}
          onReset={resetProp}
          label="Open In"
        >
          <div className="space-y-2">
            <Label className="text-xs">Open In</Label>
            <Select
              value={props.linkTarget || '_self'}
              onValueChange={(value) => setModifiedProp('linkTarget', value)}
            >
              <SelectTrigger aria-label="Open In">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_self">Same Window</SelectItem>
                <SelectItem value="_blank">New Window</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </SettingsFieldWrapper>
      )}

      {/* Custom Classes */}
      <SettingsFieldWrapper
        fieldName="className"
        isModified={isModified('className')}
        defaultValue={defaults.className}
        currentValue={props.className}
        onReset={resetProp}
        label="Custom Classes"
      >
        <div className="space-y-2">
          <Label className="text-xs">Custom Classes</Label>
          <Input aria-label="Custom Classes"
            value={props.className || ''}
            onChange={(e) => setModifiedProp('className', e.target.value)}
            placeholder="Enter Tailwind classes..."
          />
        </div>
      </SettingsFieldWrapper>
    </div>
  );
}

/**
 * Settings panel for Heading component
 * All style tabs are available by default
 */
export function HeadingSettings() {
  const {
    actions: { setProp },
    props,
  } = useNode((node) => ({
    props: node.data.props as ExtendedHeadingProps,
  }));

  return (
    <ElementSettingsSidebar
      contentSettings={
        <HeadingContentSettings
          props={props}
          setProp={setProp}
        />
      }
    />
  );
}
