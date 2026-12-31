// The schema of a message, built from the fields of the published form

import { extname } from 'path';
import { z } from 'zod';
import { shownFields, type FormField, type SubmissionValue } from '@pagepress/types';
import { detectFileType } from './file-type.js';

export const MAX_FILE_MB = 10;
export const MAX_FILES = 5;
const DEFAULT_FILE_MB = 5;
const FILE_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.pdf': 'application/pdf', '.txt': 'text/plain',
};

export interface UploadedFile {
  filename: string;
  data: Buffer;
  /** Cut off because it is larger than the largest size any form may take */
  truncated: boolean;
}

export interface Accepted {
  values: SubmissionValue[];
  /** By field name. Stored once the message is saved */
  files: Map<string, UploadedFile & { mime: string; ext: string }>;
  errors: Record<string, string>;
  /** What the visitor typed, to show the form again */
  typed: Record<string, string>;
}

const string = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const limit = (value: unknown): number | null => (string(value) !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
const oneLine = (value: string) => value.replace(/[\r\n\t\u2028\u2029]+/g, ' ').trim();

function schemaOf(field: FormField): z.ZodType<string> {
  const { props, kind } = field;
  const min = limit(props.min);
  const max = limit(props.max);
  const minLength = limit(props.minLength);
  const longest = Math.min(limit(props.maxLength) || Infinity, kind === 'textarea' ? 10_000 : 500);
  const options = (Array.isArray(props.options) ? props.options : []).map((option) => string(option).trim()).filter(Boolean);

  switch (kind) {
    case 'email':
      return z.email('Enter a valid email address').max(254);
    case 'phone':
      return z.string().regex(/^[+(]?\d[\d\s()./-]{2,30}$/, 'Enter a valid phone number');
    case 'number':
      return z.string().refine((value) => value.trim() !== '' && Number.isFinite(Number(value)), 'Enter a number')
        .refine((value) => min === null || Number(value) >= min, `Enter at least ${min}`)
        .refine((value) => max === null || Number(value) <= max, `Enter at most ${max}`);
    case 'date':
      return z.iso.date('Enter a date')
        .refine((value) => !string(props.min) || value >= string(props.min), `Choose ${string(props.min)} or later`)
        .refine((value) => !string(props.max) || value <= string(props.max), `Choose ${string(props.max)} or earlier`);
    case 'select':
    case 'radio':
      return z.string().refine((value) => options.includes(value), 'Choose one of the list');
    case 'checkbox':
    case 'consent':
      return z.literal('yes', 'Tick this box');
    default: {
      let schema = z.string().max(longest, `Use at most ${longest} characters`);
      if (minLength) schema = schema.min(minLength, `Use at least ${minLength} characters`);
      return schema;
    }
  }
}

function checkFile(field: FormField, file: UploadedFile): { mime: string; ext: string } | string {
  const ext = extname(file.filename).toLowerCase();
  const accepted = string(field.props.accept).toLowerCase().split(',').map((item) => item.trim()).filter(Boolean);
  const mime = Object.hasOwn(FILE_TYPES, ext) ? FILE_TYPES[ext]! : null;
  const maxMb = Math.min(limit(field.props.maxSizeMb) || DEFAULT_FILE_MB, MAX_FILE_MB);
  if (!mime || (accepted.length > 0 && !accepted.includes(ext))) return 'This kind of file is not allowed';
  if (file.truncated || file.data.length > maxMb * 1024 * 1024) return `The file may be at most ${maxMb} MB`;
  // The content must be what the name says
  const fits = mime === 'text/plain'
    ? !file.data.includes(0) && detectFileType(file.data) === null
    : detectFileType(file.data)?.mime === mime;
  return fits ? { mime, ext } : 'The content of this file does not fit its name';
}

/** Fields that are not in the form are ignored */
export function checkSubmission(
  fields: readonly FormField[],
  sent: ReadonlyMap<string, string>,
  uploads: ReadonlyMap<string, UploadedFile>,
): Accepted {
  const answer = (name: string): string => {
    const field = fields.find((candidate) => candidate.name === name);
    if (!field) return '';
    if (field.kind === 'hidden') return string(field.props.value);
    if (field.kind === 'file') return uploads.has(name) ? uploads.get(name)!.filename : '';
    const raw = sent.get(name) ?? '';
    return field.kind === 'textarea' ? raw.replace(/\r\n/g, '\n').trim() : oneLine(raw);
  };
  const shown = shownFields(fields, answer);
  const result: Accepted = { values: [], files: new Map(), errors: {}, typed: {} };

  for (const field of fields) {
    const { name, kind, props } = field;
    if (!shown.has(name)) continue;
    const value = answer(name);
    if (kind !== 'file' && kind !== 'hidden') result.typed[name] = value.slice(0, 10_000);
    const label = string(props.label) || name;
    const fail = (message: string) => { result.errors[name] = string(props.errorText) || message; };

    if (kind === 'hidden') {
      result.values.push({ name, label: name, type: kind, value });
      continue;
    }
    if (value === '') {
      if (props.required === true || kind === 'consent') fail(kind === 'consent' || kind === 'checkbox' ? 'Tick this box' : 'Fill in this field');
      continue;
    }
    if (kind === 'file') {
      const upload = uploads.get(name)!;
      const checked = checkFile(field, upload);
      if (typeof checked === 'string') {
        fail(checked);
        continue;
      }
      const originalName = oneLine(upload.filename).slice(0, 200);
      result.files.set(name, { ...upload, filename: originalName, ...checked });
      result.values.push({ name, label, type: kind, value: { file: '', originalName, size: upload.data.length, mime: checked.mime } });
      continue;
    }
    const parsed = schemaOf(field).safeParse(value);
    if (parsed.success) result.values.push({ name, label, type: kind, value: parsed.data });
    else fail(parsed.error.issues[0]!.message);
  }
  return result;
}
