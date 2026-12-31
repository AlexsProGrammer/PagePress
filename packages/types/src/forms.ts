// Forms: which blocks are fields, their names, when they show, and the admin's data. The renderer and the
// server that receives a message both read this, so that they cannot disagree

import { z } from 'zod';
import { GLOBAL_ELEMENT_TYPE, referencedElement } from './trees.js';

export const FORM_BLOCK = 'Form';

export const FIELD_BLOCKS = {
  FormText: 'text',
  FormEmail: 'email',
  FormPhone: 'phone',
  FormNumber: 'number',
  FormTextarea: 'textarea',
  FormSelect: 'select',
  FormCheckbox: 'checkbox',
  FormRadio: 'radio',
  FormDate: 'date',
  FormFile: 'file',
  FormHidden: 'hidden',
  FormConsent: 'consent',
} as const;

export type FormFieldKind = typeof FIELD_BLOCKS[keyof typeof FIELD_BLOCKS];

/** Names the form itself uses */
export const TRAP_FIELD = 'pp_website';
export const TOKEN_FIELD = 'pp_token';
export const TURNSTILE_FIELD = 'cf-turnstile-response';
const FIELD_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/;

export const SHOW_OPERATORS = ['equals', 'notEquals', 'filled', 'empty'] as const;

type Props = Record<string, unknown>;

interface TreeNode {
  type?: { resolvedName?: string } | string;
  props?: Props;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
  hidden?: boolean;
}
type Tree = Record<string, TreeNode | undefined>;

export interface FormField {
  /** The node ID, with the IDs of the references to global elements in front of it */
  key: string;
  kind: FormFieldKind;
  name: string;
  props: Props;
  /** The props of the field and of everything it is in, up to the form, for visibility rules */
  chain: Props[];
}

const typeOf = (node: TreeNode): string =>
  (typeof node.type === 'string' ? node.type : node.type?.resolvedName) ?? '';

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/** The fields of a form, in the order of the page. A form inside a form is not part of it */
export function formFields(tree: Tree, formNodeId: string, globals?: ReadonlyMap<string, unknown>): FormField[] {
  const fields: FormField[] = [];
  const used = new Set<string>();

  const visit = (json: Tree, nodeId: string, base: string, chain: Props[], seen: ReadonlySet<string>) => {
    const node = json[nodeId];
    if (!node || node.hidden || seen.has(base + nodeId)) return;
    const above = new Set(seen).add(base + nodeId);
    const type = typeOf(node);
    if (type === FORM_BLOCK && !(base === '' && nodeId === formNodeId)) return;
    const own = [...chain, node.props ?? {}];

    if (type === GLOBAL_ELEMENT_TYPE) {
      const elementId = referencedElement(node as Parameters<typeof referencedElement>[0]);
      const global = elementId ? globals?.get(elementId) as Tree | undefined : undefined;
      if (!global || above.has(`global:${elementId}`)) return;
      const within = new Set(above).add(`global:${elementId}`);
      for (const child of global.ROOT?.nodes ?? []) visit(global, child, `${base}${nodeId}-`, own, within);
      return;
    }

    const kind = FIELD_BLOCKS[type as keyof typeof FIELD_BLOCKS];
    if (kind) {
      const wanted = text(node.props?.name);
      let name = FIELD_NAME.test(wanted) && !wanted.startsWith('pp_') ? wanted : `field_${nodeId.replace(/[^a-zA-Z0-9]/g, '')}`;
      for (let n = 2; used.has(name); n++) name = `${name.replace(/_\d+$/, '')}_${n}`;
      used.add(name);
      fields.push({ key: base + nodeId, kind, name, props: node.props ?? {}, chain: own });
      return;
    }
    for (const child of [...(node.nodes ?? []), ...Object.values(node.linkedNodes ?? {})]) visit(json, child, base, own, above);
  };

  visit(tree, formNodeId, '', [], new Set());
  return fields;
}

/**
 * The names of the fields that are shown with these answers. A field that depends on a hidden or
 * unknown field sees it as empty
 */
export function shownFields(fields: readonly FormField[], answer: (name: string) => string): Set<string> {
  const byName = new Map(fields.map((field) => [field.name, field]));
  const shown = new Map<string, boolean>();
  const isShown = (field: FormField, seen: ReadonlySet<string>): boolean => {
    const known = shown.get(field.name);
    if (known !== undefined) return known;
    const other = text(field.props.showField);
    let result = true;
    if (other) {
      const controlling = byName.get(other);
      const value = controlling && !seen.has(other) && isShown(controlling, new Set(seen).add(field.name)) ? answer(other) : '';
      const expected = text(field.props.showValue);
      const operator = text(field.props.showOperator) || 'equals';
      result = operator === 'filled' ? value !== ''
        : operator === 'empty' ? value === ''
        : operator === 'notEquals' ? value !== expected
        : value === expected;
    }
    shown.set(field.name, result);
    return result;
  };
  return new Set(fields.filter((field) => isShown(field, new Set())).map((field) => field.name));
}

// ─── Stored messages and admin input ───────────────────────────────────

export const SUBMISSION_STATUSES = ['new', 'read', 'spam'] as const;
export type SubmissionStatus = typeof SUBMISSION_STATUSES[number];

export interface SubmissionFile {
  file: string;
  originalName: string;
  size: number;
  mime: string;
}

export interface SubmissionValue {
  name: string;
  label: string;
  type: FormFieldKind;
  value: string | SubmissionFile;
}

export interface Submission {
  id: string;
  formId: string;
  formName: string;
  data: SubmissionValue[];
  status: SubmissionStatus;
  page: string;
  createdAt: string;
}

export interface FormSummary {
  formId: string;
  formName: string;
  total: number;
  unread: number;
  spam: number;
  lastAt: string;
}

export const formSettingsSchema = z.strictObject({
  turnstileSiteKey: z.string().max(100).regex(/^[\w.-]*$/),
  /** Left out keeps the stored one, empty removes it */
  turnstileSecret: z.string().max(200).optional(),
  /** Delete messages after so many days. 0 keeps them */
  retentionDays: z.number().int().min(0).max(3650),
  spamDays: z.number().int().min(0).max(3650),
});
export type FormSettingsInput = z.infer<typeof formSettingsSchema>;
export interface FormSettingsView {
  turnstileSiteKey: string;
  hasTurnstileSecret: boolean;
  retentionDays: number;
  spamDays: number;
}

/** A cell that a spreadsheet would run as a formula gets an apostrophe in front */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
