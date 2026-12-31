// The form, its steps, its fields and the send button. The form is sent to the server as a normal form;
// the script only adds steps, conditions, and sending without loading the page again

import { z } from 'zod';
import { colorRef, FIELD_BLOCKS, TOKEN_FIELD, TRAP_FIELD, SHOW_OPERATORS, type FormFieldKind } from '@pagepress/types';
import { defineBlock, type BlockDefinition, type BlockRules, type Control, type Props, type ViewProps } from '../define.js';
import { FORM_SCRIPT } from '../form-script.js';
import { scalar, textProp } from '../values.js';

const common = { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined };

// ─── Form ──────────────────────────────────────────────────────────────

function FormView({ props, attrs, children, overlay, env }: ViewProps) {
  const form = env.form;
  // The buttons of the steps, where nobody has changed them
  const own = (value: string, english: string) => (value === english ? env.text?.(english) ?? english : value);
  const turnstile = props.turnstile === true && !!form?.turnstileSiteKey && !env.canvas;
  return (
    <div {...attrs}>
      {overlay}
      <form
        className="pp-form"
        method="post"
        encType="multipart/form-data"
        action={form?.action}
        data-pp-form=""
        data-pp-next={own(textProp(props.nextLabel, 'Next') || 'Next', 'Next')}
        data-pp-back={own(textProp(props.backLabel, 'Back') || 'Back', 'Back')}
      >
        {form?.message && <p className="pp-form-message" role="status" tabIndex={-1} autoFocus>{form.message}</p>}
        {form?.failure && <p className="pp-form-failure" role="alert">{form.failure}</p>}
        {!form?.message && (
          <>
            {form?.token && <input type="hidden" name={TOKEN_FIELD} value={form.token} />}
            {form?.csrf && <input type="hidden" name="_csrf" value={form.csrf} />}
            {form?.action && (
              <div className="pp-form-trap" aria-hidden="true">
                <label>{env.text?.('Leave this empty') ?? 'Leave this empty'}<input type="text" name={TRAP_FIELD} tabIndex={-1} autoComplete="off" /></label>
              </div>
            )}
            {children}
            {turnstile && (
              <>
                <div className="cf-turnstile" data-sitekey={form.turnstileSiteKey} />
                <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer />
              </>
            )}
          </>
        )}
      </form>
    </div>
  );
}

const textControl = (label: string, group?: string, placeholder?: string): Control =>
  ({ type: 'text', label, ...(group && { group }), ...(placeholder && { placeholder }) });

const FORM_PROPS = [
  'formName', 'successMessage', 'redirectUrl', 'notifyTo', 'notifySubject', 'notifyText', 'confirmSubject',
  'confirmText', 'webhookUrl', 'entryType', 'nextLabel', 'backLabel',
] as const;

export const Form = defineBlock({
  name: 'Form',
  version: 1,
  label: 'Form',
  icon: 'Mail',
  category: 'forms',
  palette: { id: 'form', description: 'A contact or sign-up form. Put fields, rows and a send button inside' },
  defaults: {
    formName: 'Contact', successMessage: 'Thank you, your message has been sent.', redirectUrl: '',
    notifyTo: '', notifySubject: 'New message: {{form}}', notifyText: '{{all}}',
    confirmation: false, confirmSubject: 'We got your message', confirmText: 'Thank you. We received:\n\n{{all}}',
    webhookUrl: '', entryType: '', turnstile: false, nextLabel: 'Next', backLabel: 'Back', ...common,
  },
  schema: z.object({ ...Object.fromEntries(FORM_PROPS.map((name) => [name, scalar])), confirmation: z.boolean(), turnstile: z.boolean() }),
  controls: {
    formName: textControl('Name of the form'),
    successMessage: textControl('Message after sending'),
    redirectUrl: textControl('Or go to this page', undefined, '/thank-you'),
    notifyTo: textControl('Send to these addresses', 'Email to you', 'you@example.com'),
    notifySubject: textControl('Subject'),
    notifyText: { type: 'code', label: 'Text ({{name}} inserts a field, {{all}} every field)' },
    confirmation: { type: 'switch', label: 'Send a confirmation to the sender', group: 'Email to the sender' },
    confirmSubject: textControl('Confirmation subject'),
    confirmText: { type: 'code', label: 'Confirmation text' },
    webhookUrl: textControl('Webhook address', 'More', 'https://'),
    entryType: textControl('Create a draft entry of this type', undefined, 'post'),
    turnstile: { type: 'switch', label: 'Protect with Cloudflare Turnstile' },
    nextLabel: textControl('Button text "Next"', 'Steps'),
    backLabel: textControl('Button text "Back"'),
  },
  accepts: true,
  css: () => ({
    root: {},
    parts: {
      ' > .pp-form': { 'display': 'flex', 'flex-wrap': 'wrap', 'gap': '16px', 'align-items': 'flex-start' },
      ' > .pp-form > *': { 'width': '100%' },
      ' .pp-form-trap': { 'position': 'absolute', 'left': '-9999px', 'width': '1px', 'height': '1px', 'overflow': 'hidden' },
      ' .pp-form-failure': { 'color': '#b91c1c' },
      ' .pp-form-progress': { 'width': '100%' },
      ' .pp-form-nav': { 'display': 'flex', 'gap': '8px' },
      ' .pp-form-nav button': { 'padding': '8px 16px', 'border-width': '1px', 'border-radius': '6px', 'cursor': 'pointer' },
    },
  }),
  View: FormView,
  script: FORM_SCRIPT,
});

// ─── Steps ─────────────────────────────────────────────────────────────

export const FormStep = defineBlock({
  name: 'FormStep',
  version: 1,
  label: 'Form step',
  icon: 'ListOrdered',
  category: 'forms',
  palette: { id: 'form-step', description: 'One step of a form with several steps' },
  defaults: { title: 'Step', ...common },
  schema: z.object({ title: scalar }),
  controls: { title: textControl('Title') },
  accepts: true,
  css: () => ({
    root: { 'display': 'flex', 'flex-wrap': 'wrap', 'gap': '16px', 'align-items': 'flex-start' },
    parts: { ' > *': { 'width': '100%' }, ' > .pp-step-title': { 'font-weight': '600' } },
  }),
  View: ({ props, attrs, children, overlay }: ViewProps) => (
    <div {...attrs} data-pp-step="">
      {overlay}
      <p className="pp-step-title">{textProp(props.title, '')}</p>
      {children}
    </div>
  ),
});

// ─── Fields ────────────────────────────────────────────────────────────

const optionsOf = (props: Props): string[] =>
  (Array.isArray(props.options) ? props.options : []).map((option) => textProp(option, '').trim()).filter(Boolean);

function FieldView(kind: FormFieldKind) {
  return function View({ props, attrs, overlay, env }: ViewProps) {
    const state = env.form;
    const id = `${String(attrs.id)}-input`;
    const name = state?.name ?? (textProp(props.name, '') || kind);
    if (kind === 'hidden') {
      // The server takes the value from the page, not from the browser
      return env.mode === 'server' && !env.canvas
        ? <input type="hidden" name={name} value={textProp(props.value, '')} />
        : <div {...attrs}>{overlay}<em>Hidden field: {name}</em></div>;
    }
    const conditional = textProp(props.showField, '') !== '';
    // Without JavaScript a field that may be hidden must not be required by the browser
    const required = (props.required === true || kind === 'consent') && !conditional;
    const help = textProp(props.help, '');
    const label = textProp(props.label, '');
    const describedBy = [help && `${String(attrs.id)}-help`, `${String(attrs.id)}-error`].filter(Boolean).join(' ');
    const shared = {
      id,
      name,
      required,
      'aria-describedby': describedBy,
      'aria-invalid': state?.error ? true : undefined,
      autoFocus: state?.autofocus || undefined,
    };
    const value = state?.value ?? '';
    const placeholder = textProp(props.placeholder, '') || undefined;
    const limits = {
      minLength: Number(props.minLength) > 0 ? Number(props.minLength) : undefined,
      maxLength: Number(props.maxLength) > 0 ? Number(props.maxLength) : undefined,
    };
    const range = { min: textProp(props.min, '') || undefined, max: textProp(props.max, '') || undefined };
    const mark = (props.required === true || kind === 'consent') && <span aria-hidden="true"> *</span>;

    let control;
    switch (kind) {
      case 'textarea':
        control = <textarea {...shared} {...limits} placeholder={placeholder} rows={5} defaultValue={value} />;
        break;
      case 'select':
        control = (
          <select {...shared} defaultValue={value}>
            <option value="">{placeholder ?? 'Please choose'}</option>
            {optionsOf(props).map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        );
        break;
      case 'radio':
        control = (
          <fieldset aria-describedby={describedBy}>
            <legend>{label}{mark}</legend>
            {optionsOf(props).map((option, index) => (
              <label key={option} className="pp-choice">
                <input type="radio" id={index === 0 ? id : `${id}-${index}`} name={name} value={option} required={required}
                  defaultChecked={value === option} autoFocus={index === 0 && state?.autofocus || undefined} />
                {option}
              </label>
            ))}
          </fieldset>
        );
        break;
      case 'checkbox':
      case 'consent':
        control = (
          <label className="pp-choice">
            <input {...shared} type="checkbox" value="yes" defaultChecked={value === 'yes'} />
            <span>{label}{mark}</span>
          </label>
        );
        break;
      case 'file':
        control = <input {...shared} type="file" accept={textProp(props.accept, '') || '.jpg,.jpeg,.png,.gif,.webp,.pdf,.txt'} />;
        break;
      default: {
        const type = kind === 'phone' ? 'tel' : kind;
        control = (
          <input {...shared} type={type} placeholder={placeholder} defaultValue={value}
            {...(kind === 'number' || kind === 'date' ? range : limits)}
            {...(kind === 'number' && { step: 'any' })}
            autoComplete={kind === 'email' ? 'email' : kind === 'phone' ? 'tel' : undefined} />
        );
      }
    }
    const labelled = kind === 'radio' || kind === 'checkbox' || kind === 'consent';
    return (
      <div
        {...attrs}
        data-pp-field={name}
        data-pp-required={props.required === true || kind === 'consent' ? '' : undefined}
        data-pp-error={textProp(props.errorText, '') || undefined}
        data-pp-show-field={textProp(props.showField, '') || undefined}
        data-pp-show-operator={conditional ? textProp(props.showOperator, '') || 'equals' : undefined}
        data-pp-show-value={conditional ? textProp(props.showValue, '') : undefined}
      >
        {overlay}
        {!labelled && <label htmlFor={id}>{label}{mark}</label>}
        {control}
        {help && <p className="pp-help" id={`${String(attrs.id)}-help`}>{help}</p>}
        <p className="pp-error" id={`${String(attrs.id)}-error`} hidden={!state?.error}>{state?.error}</p>
      </div>
    );
  };
}

const fieldCss = (props: Props): BlockRules => {
  const width = /^(\d+(?:\.\d+)?)%$/.exec(textProp(props.width, ''))?.[1];
  const percent = width ? Math.min(100, Math.max(10, Number(width))) : 100;
  return {
    root: percent < 100 ? { 'width': `calc(${percent}% - ${(16 * (100 - percent)) / 100}px)` } as Record<string, string> : {},
    parts: {
      ' label': { 'display': 'block', 'margin-bottom': '4px' },
      ' .pp-choice': { 'display': 'flex', 'gap': '8px', 'align-items': 'baseline' },
      ' input:not([type="checkbox"]):not([type="radio"]), select, textarea': {
        'width': '100%', 'padding': '8px 10px', 'border-width': '1px', 'border-radius': '6px',
      },
      // Browsers give a date input their own height, which differs between the builder and the page
      ' input[type="date"]': { 'height': '42px' },
      ' fieldset': { 'border-width': '0' },
      ' .pp-help': { 'font-size': '13px', 'opacity': '0.75' },
      ' .pp-error': { 'font-size': '13px', 'color': '#b91c1c' },
    },
  };
};

interface FieldOptions {
  label: string;
  icon: string;
  description: string;
  fieldLabel: string;
  name: string;
  defaults?: Props;
  controls?: Record<string, Control>;
  omit?: string[];
}

function fieldBlock(blockName: keyof typeof FIELD_BLOCKS, options: FieldOptions): BlockDefinition {
  const kind = FIELD_BLOCKS[blockName];
  const all: Record<string, Control> = {
    name: textControl('Field name (used in emails as {{name}})'),
    label: textControl('Label'),
    placeholder: textControl('Placeholder'),
    help: textControl('Help text'),
    required: { type: 'switch', label: 'Required' },
    errorText: textControl('Own error text'),
    width: { type: 'unit', label: 'Width', units: ['%'], min: 10, max: 100, fallback: '100%' },
    ...options.controls,
    showField: textControl('Show only when the field with this name', 'Condition'),
    showOperator: {
      type: 'select', label: 'Condition', fallback: 'equals',
      options: SHOW_OPERATORS.map((value) => ({ value, label: { equals: 'is', notEquals: 'is not', filled: 'is filled in', empty: 'is empty' }[value] })),
    },
    showValue: textControl('Value', undefined, 'yes for a ticked box'),
  };
  for (const name of options.omit ?? []) delete all[name];
  return defineBlock({
    name: blockName,
    version: 1,
    label: options.label,
    icon: options.icon,
    category: 'forms',
    palette: { id: blockName.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase(), description: options.description },
    defaults: {
      name: options.name, label: options.fieldLabel, placeholder: '', help: '', required: false, errorText: '',
      width: '100%', showField: '', showOperator: 'equals', showValue: '', ...options.defaults, ...common,
    },
    schema: z.object({
      name: scalar, label: scalar, placeholder: scalar, help: scalar, required: z.boolean(), errorText: scalar, width: scalar,
      showField: scalar, showOperator: scalar, showValue: scalar, value: scalar, min: scalar, max: scalar,
      minLength: scalar, maxLength: scalar, accept: scalar, maxSizeMb: scalar, options: z.array(z.string()),
    }),
    controls: all,
    accepts: false,
    css: fieldCss,
    View: FieldView(kind),
  });
}

const lengths: Record<string, Control> = {
  minLength: { type: 'text', label: 'Shortest length', group: 'Rules' },
  maxLength: { type: 'text', label: 'Longest length' },
};
const rangeControls: Record<string, Control> = {
  min: { type: 'text', label: 'Smallest', group: 'Rules' },
  max: { type: 'text', label: 'Largest' },
};
const choices: Record<string, Control> = { options: { type: 'list', label: 'Choices, one per line' } };

export const FORM_FIELD_BLOCKS: BlockDefinition[] = [
  fieldBlock('FormText', { label: 'Text field', icon: 'Type', description: 'One line of text', fieldLabel: 'Name', name: 'name', controls: lengths }),
  fieldBlock('FormEmail', { label: 'Email field', icon: 'AtSign', description: 'An email address', fieldLabel: 'Email', name: 'email' }),
  fieldBlock('FormPhone', { label: 'Phone field', icon: 'Phone', description: 'A phone number', fieldLabel: 'Phone', name: 'phone' }),
  fieldBlock('FormNumber', { label: 'Number field', icon: 'Hash', description: 'A number', fieldLabel: 'Number', name: 'number', controls: rangeControls }),
  fieldBlock('FormTextarea', { label: 'Long text field', icon: 'AlignLeft', description: 'Several lines of text', fieldLabel: 'Message', name: 'message', controls: lengths }),
  fieldBlock('FormSelect', { label: 'Select field', icon: 'ChevronDown', description: 'Choose one from a list', fieldLabel: 'Choose', name: 'choice', defaults: { options: ['First', 'Second'] }, controls: choices }),
  fieldBlock('FormRadio', { label: 'Radio field', icon: 'CircleDot', description: 'Choose one of several', fieldLabel: 'Choose one', name: 'radio', defaults: { options: ['First', 'Second'] }, controls: choices, omit: ['placeholder'] }),
  fieldBlock('FormCheckbox', { label: 'Checkbox', icon: 'CheckSquare', description: 'Yes or no', fieldLabel: 'Yes', name: 'checkbox', omit: ['placeholder'] }),
  fieldBlock('FormDate', { label: 'Date field', icon: 'Calendar', description: 'A date', fieldLabel: 'Date', name: 'date', controls: rangeControls, omit: ['placeholder'] }),
  fieldBlock('FormFile', {
    label: 'File field', icon: 'Paperclip', description: 'Upload an image, PDF or text file', fieldLabel: 'File', name: 'file', omit: ['placeholder'],
    defaults: { accept: '', maxSizeMb: 5 },
    controls: { accept: textControl('Allowed endings', 'Rules', '.pdf,.jpg'), maxSizeMb: textControl('Largest size in MB (at most 10)') },
  }),
  fieldBlock('FormHidden', {
    label: 'Hidden field', icon: 'EyeOff', description: 'A fixed value that is sent along', fieldLabel: 'Hidden', name: 'source',
    defaults: { value: '' }, controls: { value: textControl('Value') },
    omit: ['label', 'placeholder', 'help', 'required', 'errorText', 'width'],
  }),
  fieldBlock('FormConsent', {
    label: 'Consent', icon: 'ShieldCheck', description: 'A box that must be ticked, such as for the privacy policy',
    fieldLabel: 'I agree to the processing of my data', name: 'consent', omit: ['placeholder', 'required'],
  }),
];

export const FormSubmit = defineBlock({
  name: 'FormSubmit',
  version: 1,
  label: 'Send button',
  icon: 'Send',
  category: 'forms',
  palette: { id: 'form-submit', description: 'Sends the form' },
  defaults: { buttonLabel: 'Send', ...common },
  schema: z.object({ buttonLabel: scalar }),
  controls: { buttonLabel: textControl('Button text') },
  accepts: false,
  css: () => ({
    root: {},
    parts: { ' button': { 'padding': '10px 20px', 'border-radius': '6px', 'background-color': colorRef('primary'), 'color': '#ffffff', 'cursor': 'pointer' } },
  }),
  View: ({ props, attrs, overlay }: ViewProps) => (
    <div {...attrs} data-pp-submit="">
      {overlay}
      <button type="submit">{textProp(props.buttonLabel, 'Send') || 'Send'}</button>
    </div>
  ),
});

