// One control of the Content tab, from the description in the block's definition

import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import type { BlockDefinition, Control, Props } from '@pagepress/blocks';
import type { DynamicBinding, DynamicBindings } from '@pagepress/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { editorHtml, setRichText } from '../adapter/useInlineEditing';
import { BoundValueNotice } from '../dynamic/BindingControl';
import { DynamicTagButton } from '../dynamic/DynamicTagButton';
import { RichTextEditor } from '../editor';
import { useTheme } from '../global/useTheme';
import { ColorInput } from '../inspector/inputs/ColorInput';
import { IconPicker } from '../inspector/inputs/IconPicker';
import { TagSelector, type HtmlTag } from '../inspector/inputs/TagSelector';
import { WidthInput } from '../inspector/inputs/WidthInput';
import { MediaPickerDialog } from '../inspector/MediaPickerDialog';
import { SettingsFieldWrapper } from '../inspector/SettingsFieldWrapper';
import { t } from '@/i18n';

export type SetProp = (change: (props: Props) => void) => void;

export interface Field {
  id: string;
  control: Control;
  props: Props;
  value: unknown;
  set: (value: unknown) => void;
  setProp: SetProp;
  name: string;
}

const placeholderOf = ({ control, props }: Field) =>
  typeof control.placeholder === 'function' ? control.placeholder(props) : control.placeholder;

/** The preview of a chosen picture */
function Preview({ src }: { src: string }) {
  const [failed, setFailed] = useState('');
  return (
    <div className="mt-2 rounded-md overflow-hidden border bg-muted w-full h-24">
      {failed === src
        ? <div className="flex items-center justify-center h-full text-xs text-muted-foreground">{t('Invalid URL or image failed to load')}</div>
        : <img src={src} alt={t('Preview')} className="w-full h-full object-contain" onError={() => setFailed(src)} />}
    </div>
  );
}

function MediaInput({ field, control }: { field: Field; control: Extract<Control, { type: 'image' | 'media' }> }) {
  const [open, setOpen] = useState(false);
  const value = String(field.value ?? '');
  return (
    <>
      <div className="flex gap-2">
        <Input
          aria-label={control.label}
          value={value}
          onChange={(e) => field.set(e.target.value)}
          placeholder={placeholderOf(field)}
          className="flex-1"
          readOnly={control.readOnly}
        />
        <Button variant="outline" size="icon" onClick={() => setOpen(true)} title={control.accept === 'image' ? t('Browse images') : t('Browse media library')}>
          <FolderOpen className="h-4 w-4" />
        </Button>
      </div>
      {control.preview && value && <Preview src={value} />}
      <MediaPickerDialog
        open={open}
        onOpenChange={setOpen}
        accept={control.accept}
        onSelect={(media) => field.setProp((p) => {
          p[control.prop ?? field.name] = media.url;
          if (control.altProp && media.altText) p[control.altProp] = media.altText;
        })}
      />
    </>
  );
}

export function ControlInput({ field }: { field: Field }) {
  const theme = useTheme();
  const { control, value, set, props, id } = field;

  switch (control.type) {
    case 'text':
    case 'link':
      return <Input aria-label={control.label} value={String(value ?? '')} onChange={(e) => set(e.target.value)} placeholder={placeholderOf(field)} />;
    case 'code':
      return <Textarea aria-label={control.label} value={String(value ?? '')} onChange={(e) => set(e.target.value)} className="font-mono text-xs" />;
    case 'list':
      return (
        <Textarea
          aria-label={control.label}
          value={Array.isArray(value) ? value.join('\n') : ''}
          onChange={(e) => set(e.target.value.split('\n'))}
        />
      );
    case 'richtext':
      return (
        <RichTextEditor
          autoFocus={false}
          content={editorHtml(props, field.name, control)}
          onChange={(html) => field.setProp((p) => setRichText(p, field.name, control, html))}
          placeholder={placeholderOf(field)}
          minimalMode={control.minimal}
          className={`${control.minimal ? 'min-h-[60px]' : 'min-h-[100px]'} border rounded-md p-2 text-sm`}
        />
      );
    case 'number':
      return (
        <Slider
          aria-label={control.label}
          value={[Number(value ?? 0)]}
          onValueChange={([next]) => set(next)}
          min={control.min}
          max={control.max}
          step={control.step}
        />
      );
    case 'select': {
      const options = typeof control.options === 'function' ? control.options(props, theme) : control.options;
      return (
        <Select value={String(value ?? '')} onValueChange={(next) => set(options.find((option) => String(option.value) === next)?.value ?? next)}>
          <SelectTrigger aria-label={control.label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => <SelectItem key={option.value} value={String(option.value)}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    }
    case 'switch':
      return (
        <div className="flex items-center gap-2">
          <input type="checkbox" id={id} checked={!!value} onChange={(e) => set(e.target.checked)} className="rounded border-gray-300" />
          <Label htmlFor={id} className="text-xs">{control.label}</Label>
        </div>
      );
    case 'color':
      return <ColorInput value={String(value ?? '')} onChange={set} />;
    case 'icon':
      return <IconPicker value={String(value ?? '')} onChange={set} />;
    case 'tag':
      return <TagSelector value={(value as HtmlTag) || 'div'} onChange={set} label="" />;
    case 'unit':
      return (
        <WidthInput
          value={String(value || (control.themeDefault?.(theme) ?? control.fallback ?? ''))}
          onChange={set}
          allowedUnits={[...control.units]}
          min={control.min}
          max={control.max}
          placeholder={placeholderOf(field)}
        />
      );
    case 'image':
    case 'media':
      return <MediaInput field={field} control={control} />;
  }
}

/** The texts of a control, which the block defines in English, in the language of the admin */
function translated(control: Control): Control {
  const result = { ...control, label: t(control.label), ...(control.group && { group: t(control.group) }) } as Control;
  if (result.type === 'select') {
    const { options } = result;
    const each = (list: Extract<typeof options, unknown[]>) => list.map((option) => ({ ...option, label: t(option.label) }));
    result.options = typeof options === 'function' ? (props, theme) => each(options(props, theme)) : each(options);
  }
  return result;
}

export function ControlRenderer({ name, control: defined, block, props, setProp }: {
  name: string;
  control: Control;
  block: BlockDefinition;
  props: Props;
  setProp: SetProp;
}) {
  const theme = useTheme();
  const control = translated(defined);
  if (control.showIf && !control.showIf(props)) return null;

  const prop = control.prop ?? name;
  const value = props[prop] ?? control.fallback;
  const initial = block.defaults[prop] ?? control.fallback;
  const binding = (props.dynamicBindings as DynamicBindings | undefined)?.[prop];

  const set = (next: unknown) => setProp((p) => {
    p[prop] = next;
    control.onChange?.(p, next);
  });
  const bind = (next: DynamicBinding | undefined) => setProp((p) => {
    const bindings = (p.dynamicBindings ??= {}) as DynamicBindings;
    if (next) bindings[prop] = next;
    else delete bindings[prop];
  });
  const reset = () => setProp((p) => {
    p[prop] = block.defaults[prop];
    if (control.type === 'richtext') p[control.htmlProp] = block.defaults[control.htmlProp];
    control.onChange?.(p, block.defaults[prop]);
  });

  const field: Field = { id: `control-${block.name}-${name}`, name, control, props, value, set, setProp };
  const hint = control.hint?.(props, theme);
  const isModified = props[prop] !== undefined && value !== initial && !(value === '' && initial === undefined);

  const wrapped = (
    <SettingsFieldWrapper
      fieldName={prop}
      isModified={isModified}
      defaultValue={block.defaults[prop]}
      currentValue={value}
      onReset={reset}
      label={control.label}
    >
      <div className="space-y-2">
        {control.type !== 'switch' && (
          <div className="flex items-center justify-between">
            <Label className="text-xs">
              {control.label}
              {control.type === 'number' && ` (${String(value ?? 0)}${control.suffix ?? ''})`}
            </Label>
            {control.dynamic && (
              <DynamicTagButton binding={binding} onBindingChange={bind} valueTypeFilter={[...control.dynamic]} />
            )}
          </div>
        )}
        {binding ? <BoundValueNotice binding={binding} /> : <ControlInput field={field} />}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </SettingsFieldWrapper>
  );
  if (!control.group) return wrapped;
  return (
    <div className="pt-2 border-t space-y-3">
      <Label className="text-xs text-muted-foreground">{control.group}</Label>
      {wrapped}
    </div>
  );
}
