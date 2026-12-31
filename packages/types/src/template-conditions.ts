// Which template shows what: the rules of "use for" with "except", and the one place that decides
// which template wins. The API renders with it and the admin explains its result with it

import { z } from 'zod';
import { TYPE_SLUG } from './content.js';

export const TEMPLATE_KINDS = ['header', 'footer', 'notfound', 'custom', 'single', 'archive', 'category', 'search'] as const;
export type TemplateKind = typeof TEMPLATE_KINDS[number];

/** Kinds that exist only once */
export const SINGLETON_TEMPLATE_KINDS: readonly TemplateKind[] = ['notfound'];
/** Kinds that have "use for" rules */
export const CONDITIONAL_TEMPLATE_KINDS: readonly TemplateKind[] = ['header', 'footer', 'single', 'archive', 'category', 'search'];

export const templateRuleSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('site') }),
  /** Every entry of a type, and its archive and category pages. `page` stands for all pages */
  z.strictObject({ kind: z.literal('type'), type: z.string().regex(TYPE_SLUG) }),
  /** A category or tag: its entries and its page */
  z.strictObject({ kind: z.literal('term'), termId: z.string().min(1).max(100) }),
  /** Certain pages or entries */
  z.strictObject({ kind: z.literal('entries'), ids: z.array(z.string().min(1).max(100)).min(1).max(500) }),
]);
export type TemplateRule = z.infer<typeof templateRuleSchema>;

export const templateConditionsSchema = z.strictObject({
  /** Empty means the whole site */
  include: z.array(templateRuleSchema).max(50).default([]),
  exclude: z.array(templateRuleSchema).max(50).default([]),
});
export type TemplateConditions = z.output<typeof templateConditionsSchema>;

/** What a template is chosen for */
export interface TemplateTarget {
  kind: 'page' | 'entry' | 'archive' | 'category' | 'search' | 'notfound';
  /** Of a page or entry */
  id?: string;
  /** `page` or the slug of a content type */
  type?: string;
  termIds?: readonly string[];
}

export interface TemplateCandidate {
  id: string;
  title: string;
  conditions: TemplateConditions | null;
  /** To break a tie between equally specific rules: the newest wins */
  createdAt: number;
}

/** How specific a kind of rule is. A higher one wins */
const SPECIFICITY: Record<TemplateRule['kind'], number> = { site: 1, type: 2, term: 3, entries: 4 };
const RULE_NAMES: Record<TemplateRule['kind'], string> = {
  site: 'the whole site', type: 'the content type', term: 'a category', entries: 'certain entries',
};

function matches(rule: TemplateRule, target: TemplateTarget): boolean {
  switch (rule.kind) {
    case 'site': return true;
    case 'type': return target.type === rule.type;
    case 'term': return !!target.termIds?.includes(rule.termId);
    case 'entries': return !!target.id && rule.ids.includes(target.id);
  }
}

export interface TemplateMatch {
  id: string;
  title: string;
  /** 0 when the template does not apply */
  specificity: number;
  reason: string;
}

export interface TemplateChoice {
  winner: TemplateMatch | null;
  /** Every candidate, the best first */
  matches: TemplateMatch[];
}

function judge(candidate: TemplateCandidate, target: TemplateTarget): TemplateMatch {
  const { id, title, conditions } = candidate;
  const excluded = conditions?.exclude.find((rule) => matches(rule, target));
  if (excluded) return { id, title, specificity: 0, reason: `Excluded by ${RULE_NAMES[excluded.kind]}` };
  const include = conditions?.include.length ? conditions.include : [{ kind: 'site' } as const];
  const best = include.filter((rule) => matches(rule, target))
    .sort((a, b) => SPECIFICITY[b.kind] - SPECIFICITY[a.kind])[0];
  return best
    ? { id, title, specificity: SPECIFICITY[best.kind], reason: `Applies to ${RULE_NAMES[best.kind]}` }
    : { id, title, specificity: 0, reason: 'No rule applies' };
}

/** The most specific template for a target; of equally specific ones the newest */
export function chooseTemplate(candidates: readonly TemplateCandidate[], target: TemplateTarget): TemplateChoice {
  const judged = candidates
    .map((candidate) => ({ match: judge(candidate, target), createdAt: candidate.createdAt }))
    .sort((a, b) => b.match.specificity - a.match.specificity || b.createdAt - a.createdAt || a.match.id.localeCompare(b.match.id));
  const list = judged.map((entry) => entry.match);
  return { winner: list[0] && list[0].specificity > 0 ? list[0] : null, matches: list };
}
