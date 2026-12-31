// The controls of the settings page, made from the Zod schema of a plugin. `.meta()` of a field can give
// `title`, `description` and `control` ('color', 'image', 'richtext' or 'link')

import { z } from 'zod';
import type { Schema } from '@pagepress/plugin-sdk';

export type SettingsControl = { label: string; hint?: string } & (
  | { type: 'text' | 'link' | 'color' | 'switch' | 'list' | 'code' }
  | { type: 'number'; min?: number; max?: number; step: number }
  | { type: 'select'; options: Array<{ value: string | number; label: string }> }
  | { type: 'image'; accept: 'image' }
);

interface JsonField {
  type?: string;
  title?: string;
  description?: string;
  control?: string;
  format?: string;
  enum?: Array<string | number>;
  minimum?: number;
  maximum?: number;
  items?: { type?: string };
}

/** `showTitle` becomes `Show title` */
const labelOf = (key: string) => {
  const words = key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function controlOf(key: string, field: JsonField): SettingsControl | null {
  const base = { label: field.title ?? labelOf(key), ...(field.description ? { hint: field.description } : {}) };
  if (field.enum) return { ...base, type: 'select', options: field.enum.map((value) => ({ value, label: labelOf(String(value)) })) };
  switch (field.type) {
    case 'boolean': return { ...base, type: 'switch' };
    case 'number':
    case 'integer': {
      // Zod writes the limits of safe integers where the plugin set none
      const bounded = (value: number | undefined) => (value !== undefined && Math.abs(value) < Number.MAX_SAFE_INTEGER ? value : undefined);
      return { ...base, type: 'number', min: bounded(field.minimum), max: bounded(field.maximum), step: field.type === 'integer' ? 1 : 0.1 };
    }
    case 'array': return field.items?.type === 'string' ? { ...base, type: 'list' } : null;
    case 'string':
      if (field.control === 'color') return { ...base, type: 'color' };
      if (field.control === 'image') return { ...base, type: 'image', accept: 'image' };
      if (field.control === 'richtext') return { ...base, type: 'code' };
      return { ...base, type: field.control === 'link' || field.format === 'uri' ? 'link' : 'text' };
    default: return null;
  }
}

/** A field this cannot show is left out, and keeps its value */
export function settingsControls(schema: Schema | undefined): Record<string, SettingsControl> {
  if (!schema) return {};
  let json: { properties?: Record<string, JsonField> };
  try {
    json = z.toJSONSchema(schema as z.ZodType, { io: 'input', unrepresentable: 'any' }) as typeof json;
  } catch {
    return {};
  }
  return Object.fromEntries(Object.entries(json.properties ?? {}).flatMap(([key, field]) => {
    const control = controlOf(key, field);
    return control ? [[key, control] as const] : [];
  }));
}
