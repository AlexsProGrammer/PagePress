// Managed scripts: all custom code of a site in one place. API and admin share these definitions

import { z } from 'zod';
import { TYPE_SLUG } from './content.js';

export const SCRIPT_TYPES = ['js', 'css', 'html', 'server'] as const;
export const SCRIPT_POSITIONS = ['head', 'body_start', 'body_end'] as const;
export const SCRIPT_LOADING = ['normal', 'defer', 'async', 'module'] as const;
export const CONSENT_CATEGORIES = ['necessary', 'statistics', 'marketing'] as const;
/** The categories a script only runs in after the visitor agreed. `necessary` always runs */
export const OPTIONAL_CONSENT = ['statistics', 'marketing'] as const;

/** The cookie that holds the visitor's choice: categories joined with a dot, or `none` */
export const CONSENT_COOKIE = 'pp_consent';
/** The cookie with the IDs of the disabled scripts that the logged-in user wants to try */
export const SCRIPT_TEST_COOKIE = 'pp_script_test';

export type ScriptType = typeof SCRIPT_TYPES[number];
export type ScriptPosition = typeof SCRIPT_POSITIONS[number];
export type ScriptLoading = typeof SCRIPT_LOADING[number];
export type ConsentCategory = typeof CONSENT_CATEGORIES[number];

export const scriptConditionsSchema = z.strictObject({
  /** Which pages the script runs on. `pages`, `templates` and `types` use the list of the same name */
  scope: z.enum(['site', 'pages', 'templates', 'types']).default('site'),
  pages: z.array(z.string().max(100)).max(500).default([]),
  /** Header, footer or 404 templates in use on the page */
  templates: z.array(z.string().max(100)).max(100).default([]),
  /** `page` or the slugs of content types */
  types: z.array(z.string().regex(TYPE_SLUG)).max(50).default([]),
  login: z.enum(['any', 'logged_in', 'logged_out']).default('any'),
});
export type ScriptConditions = z.output<typeof scriptConditionsSchema>;

/** An external address: https, or a file of this site */
const source = z.string().max(2000).refine(
  (value) => value === '' || /^https:\/\/[^\s"'<>\\]+$/.test(value) || /^\/(?!\/)[^\s"'<>\\]*$/.test(value),
  'Enter an address starting with https:// or /',
);

export const scriptInputSchema = z.strictObject({
  name: z.string().trim().min(1, 'Name is required').max(100),
  description: z.string().max(500).default(''),
  type: z.enum(SCRIPT_TYPES),
  code: z.string().max(100_000, 'At most 100000 characters').default(''),
  src: source.default(''),
  position: z.enum(SCRIPT_POSITIONS).default('head'),
  loading: z.enum(SCRIPT_LOADING).default('normal'),
  conditions: scriptConditionsSchema.prefault({}),
  consentCategory: z.enum(CONSENT_CATEGORIES).nullable().default(null),
  enabled: z.boolean().default(false),
}).refine((script) => !script.src || script.type === 'js' || script.type === 'css', {
  message: 'Only JavaScript and CSS can have an external address',
  path: ['src'],
});
export type ScriptInput = z.output<typeof scriptInputSchema>;

export interface ScriptError {
  id: string;
  message: string;
  line: number | null;
  page: string | null;
  createdAt: string;
}

export interface Script extends ScriptInput {
  id: string;
  sortOrder: number;
  updatedAt: string;
  lastError: ScriptError | null;
}

export interface ScriptRevision {
  id: string;
  createdAt: string;
  author: string | null;
  data: ScriptInput;
}

/** Code that a page holds itself. It stays there and is only listed */
export interface PageCodeEntry {
  pageId: string;
  title: string;
  parts: Array<'css' | 'jsHead' | 'jsBody'>;
}

export interface ScriptList {
  scripts: Script[];
  pageCode: PageCodeEntry[];
  /** `ALLOW_SERVER_SCRIPTS` */
  serverAllowed: boolean;
  safeMode: boolean;
  /** The IDs that run for the current user although they are off */
  testing: string[];
}
