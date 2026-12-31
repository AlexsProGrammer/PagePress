// The managed scripts on public pages. The renderer describes each request, and the core filters of
// `page.head`, `page.bodyStart` and `page.bodyEnd` add what applies to it

import { createHash } from 'crypto';
import { asc } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import {
  CONSENT_COOKIE, OPTIONAL_CONSENT, SCRIPT_TEST_COOKIE, isVisible, type ScriptPosition, type VisibilityRules,
} from '@pagepress/types';
import type { Hooks } from '@pagepress/plugin-sdk';
import { db } from './db.js';
import { env } from './env.js';
import { scripts, type ScriptRow } from './schema.js';
import { safeScript } from './content-safety.js';
import { getSessionUser } from './auth.js';
import { resolveRole } from './permissions.js';
import { SESSION_COOKIE_NAME } from './session-cookie.js';
import type { RenderContext } from './render-context.js';

/** Where the longer scripts and stylesheets are served. Reserved, so no page can take it */
export const SCRIPT_FILES = '/pp-scripts';
/** CSS and JavaScript longer than this become a file the browser can keep */
export const INLINE_LIMIT = 2048;

/** What of a request decides which scripts a page gets */
export interface ScriptVisitor {
  consent: ReadonlySet<string>;
  /** Disabled scripts the user tries out. Only for users with code.write */
  testing: ReadonlySet<string>;
  /** Errors of scripts are collected from the pages of logged-in users */
  report: boolean;
}

const NOBODY: ScriptVisitor = { consent: new Set(), testing: new Set(), report: false };

export const consentOf = (request: FastifyRequest): ReadonlySet<string> =>
  new Set((request.cookies[CONSENT_COOKIE] ?? '').split('.'));

export const testCookieIds = (request: FastifyRequest): string[] =>
  (request.cookies[SCRIPT_TEST_COOKIE] ?? '').split('.').filter(Boolean);

export async function scriptVisitorOf(request: FastifyRequest): Promise<ScriptVisitor> {
  const consent = consentOf(request);
  const token = request.cookies[SESSION_COOKIE_NAME];
  const found = token ? await getSessionUser(token) : null;
  if (!found) return { ...NOBODY, consent };

  // The cookie alone means nothing: anybody can set one. The permission decides
  const wanted = testCookieIds(request);
  const mayTest = wanted.length > 0 && (await resolveRole(found.user)).permissions.includes('code.write');
  return { consent, testing: new Set(mayTest ? wanted : []), report: true };
}

interface RenderScripts {
  visitor: ScriptVisitor;
  /** The header, footer and 404 templates of this page */
  templates: string[];
  /** Set when the result depends on who asks, so that nobody else gets it from a cache */
  personal: boolean;
  /** Loaded once for the three places */
  rows?: Promise<ScriptRow[]>;
}

const requests = new WeakMap<RenderContext, RenderScripts>();

/** Called by the renderer before the filters run. Read `personal` afterwards */
export function describeRender(context: RenderContext, visitor: ScriptVisitor | undefined, templates: string[]): RenderScripts {
  const entry: RenderScripts = { visitor: visitor ?? NOBODY, templates, personal: false };
  requests.set(context, entry);
  return entry;
}

export const loadScripts = () => db.select().from(scripts).orderBy(asc(scripts.sortOrder), asc(scripts.createdAt), asc(scripts.id));

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'script';

/** The name of a script in the console of the browser. Unique, so that an error points at one script */
function sourceNames(rows: readonly ScriptRow[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const row of rows) count.set(`${slugOf(row.name)}.${row.type}`, (count.get(`${slugOf(row.name)}.${row.type}`) ?? 0) + 1);
  return new Map(rows.map((row) => {
    const slug = slugOf(row.name);
    const suffix = count.get(`${slug}.${row.type}`)! > 1 ? `-${row.id.slice(0, 6)}` : '';
    return [row.id, `pagepress/${slug}${suffix}.${row.type === 'css' ? 'css' : 'js'}`];
  }));
}

export interface ScriptFile {
  content: string;
  type: 'js' | 'css';
  hash: string;
}

const needsFile = (row: ScriptRow) => (row.type === 'js' || row.type === 'css') && !row.src && row.code !== ''
  && (Buffer.byteLength(row.code) > INLINE_LIMIT || (row.type === 'js' && (row.loading === 'defer' || row.loading === 'async')));

export function scriptFile(row: ScriptRow, rows: readonly ScriptRow[]): ScriptFile {
  const type = row.type === 'css' ? 'css' : 'js';
  const content = type === 'css' ? row.code : `${row.code}\n//# sourceURL=${sourceNames(rows).get(row.id)!}`;
  return { content, type, hash: createHash('sha256').update(content).digest('hex').slice(0, 16) };
}

const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const LOADING = { normal: '', defer: ' defer', async: ' async', module: ' type="module"' } as const;

/** The tag of one script, and how the error reporter recognises it */
function tagOf(row: ScriptRow, rows: readonly ScriptRow[]): { html: string; marks: string[] } {
  if (row.type === 'html') return { html: row.code, marks: [] };

  if (row.src || needsFile(row)) {
    const file = row.src ? null : scriptFile(row, rows);
    const url = row.src || `${SCRIPT_FILES}/${row.id}.${file!.hash}.${file!.type}`;
    if (row.type === 'css') return { html: `<link rel="stylesheet" href="${attribute(url)}">`, marks: [] };
    return {
      html: `<script src="${attribute(url)}"${LOADING[row.loading]}></script>`,
      marks: row.src ? [row.src] : [`${SCRIPT_FILES}/${row.id}.`, sourceNames(rows).get(row.id)!],
    };
  }
  if (!row.code) return { html: '', marks: [] };
  if (row.type === 'css') return { html: `<style>${row.code.replace(/<\//g, '<\\/')}</style>`, marks: [] };

  const name = sourceNames(rows).get(row.id)!;
  const module = row.loading === 'module' ? LOADING.module : '';
  // The code starts right after the tag, so that the line numbers of errors are those of the editor
  return { html: `<script${module}>${safeScript(row.code)}\n//# sourceURL=${name}</script>`, marks: [name] };
}

/** Sends errors of the managed scripts to the server, with the line in the script */
function reporter(marks: Record<string, string>): string {
  const map = JSON.stringify(marks).replace(/</g, '\\u003c');
  return `<script>(function(m){var sent=0;addEventListener('error',function(e){var f=e.filename||'',s=(e.error&&e.error.stack)||'';`
    + `for(var k in m){var own=f.indexOf(k)>=0;if(!own&&s.indexOf(k)<0)continue;`
    + `var l=own?e.lineno:parseInt((s.slice(s.indexOf(k)+k.length).match(/^[^:\\s]*:(\\d+)/)||[])[1],10)||0;`
    + `if(sent++<20)fetch('/pp-admin/api/script-errors',{method:'POST',credentials:'same-origin',keepalive:true,`
    + `headers:{'content-type':'application/json'},body:JSON.stringify({scriptId:m[k],message:String(e.message).slice(0,500),line:l,page:location.pathname.slice(0,300)})});`
    + `return}},true)})(${map})</script>`;
}

function conditionsMatch(row: ScriptRow, context: RenderContext, templates: readonly string[]): boolean {
  const { scope, pages, templates: wanted, types, login } = row.conditions;
  const page = context.page;
  if (scope === 'pages' && !(page && pages.includes(page.id))) return false;
  if (scope === 'templates' && !wanted.some((id) => templates.includes(id))) return false;
  if (scope === 'types' && !(page && types.includes(page.type ?? 'page'))) return false;
  if (login === 'any') return true;

  const rules: VisibilityRules = {
    enabled: true,
    groupLogic: 'and',
    groups: [{ id: 'login', logic: 'and', conditions: [{ id: 'login', subject: login === 'logged_in' ? 'user.logged_in' : 'user.logged_out', operator: 'equals', value: '' }] }],
  };
  return isVisible(rules, { loggedIn: !!context.viewer, role: context.viewer?.role ?? '', isHomepage: page?.isHomepage ?? false }, 'desktop');
}

const HEADINGS: Record<ScriptPosition, string> = { head: 'head', body_start: 'bodyStart', body_end: 'bodyEnd' };

async function scriptsFor(position: ScriptPosition, context: RenderContext): Promise<string> {
  const request = requests.get(context);
  // Safe mode runs no custom code, so that a broken script cannot block the site
  if (!request || env.PAGEPRESS_SAFE_MODE) return '';

  const rows = await (request.rows ??= Promise.resolve(loadScripts()));
  const { visitor } = request;
  const applies = (row: ScriptRow) => {
    if (row.type === 'server') return false;
    const tried = visitor.testing.has(row.id);
    if (!row.enabled && !tried) return false;
    if (!conditionsMatch(row, context, request.templates)) return false;
    // Not in the page at all before the visitor agreed
    return tried || !row.consentCategory || !(OPTIONAL_CONSENT as readonly string[]).includes(row.consentCategory)
      || visitor.consent.has(row.consentCategory);
  };

  if (rows.some((row) => row.enabled && row.conditions.login !== 'any')) request.personal = true;
  if (visitor.testing.size > 0) request.personal = true;

  const tags = rows.filter(applies).map((row) => ({ row, ...tagOf(row, rows) }));
  let html = tags.filter((tag) => tag.row.position === position).map((tag) => tag.html).filter(Boolean).join('\n  ');

  // The reporter goes first in the head, and knows the scripts of all three places
  if (position === 'head' && visitor.report) {
    const marks = Object.fromEntries(tags.flatMap((tag) => tag.marks.map((mark) => [mark, tag.row.id])));
    if (Object.keys(marks).length > 0) {
      request.personal = true;
      html = `${reporter(marks)}${html ? `\n  ${html}` : ''}`;
    }
  }
  return html;
}

export function registerScriptFilters(hooks: Hooks, owner: string): void {
  for (const position of Object.keys(HEADINGS) as ScriptPosition[]) {
    const name = `page.${HEADINGS[position]}` as 'page.head' | 'page.bodyStart' | 'page.bodyEnd';
    hooks.filters.on(name, async (value, context) => {
      const added = await scriptsFor(position, context);
      return added ? [value, added].filter(Boolean).join('\n  ') : value;
    }, { owner, priority: 5 });
  }
}
