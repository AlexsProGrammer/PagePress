// "Use for" and "except" of a header, footer or entry template

import { useQuery } from '@tanstack/react-query';
import type { TemplateConditions, TemplateRule } from '@pagepress/types';
import { api } from '@/api';
import { contentTypeKeys, useContentTypes } from '@/api/entries';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';

interface Choice {
  id: string;
  title: string;
}

const RULE_LABELS: Record<TemplateRule['kind'], string> = {
  site: t('Whole site'),
  type: t('Content type'),
  term: t('Category or tag'),
  entries: t('Certain pages or entries'),
};

const SELECT = 'h-9 rounded-md border bg-background px-2 text-sm';

function useChoices() {
  const types = useContentTypes();
  const taxonomies = useQuery({
    queryKey: contentTypeKeys.taxonomies,
    queryFn: async () => (await api.contentTypes.taxonomies()).taxonomies,
  });
  const pages = useQuery({
    queryKey: ['templates', 'targets', 'pages'],
    queryFn: async () => (await api.pages.list({ limit: 100 })).pages,
  });
  const entries = useQuery({
    queryKey: ['templates', 'targets', 'entries', types.data?.map((type) => type.slug)],
    queryFn: async () => (await Promise.all((types.data ?? []).map((type) =>
      api.entries.list({ type: type.slug, limit: 100 })))).flatMap((result) => result.entries),
    enabled: !!types.data,
  });
  return {
    types: [{ id: 'page', title: t('Pages') }, ...(types.data ?? []).map((type) => ({ id: type.slug, title: type.name }))],
    terms: (taxonomies.data ?? []).flatMap((taxonomy) =>
      taxonomy.terms.map((term) => ({ id: term.id, title: `${taxonomy.name}: ${term.name}` }))),
    entries: [...(pages.data ?? []), ...(entries.data ?? [])].map((row) => ({ id: row.id, title: row.title })),
  };
}

type Choices = ReturnType<typeof useChoices>;

/** A new rule of a kind, with the first thing there is to choose */
function newRule(kind: TemplateRule['kind'], choices: Choices): TemplateRule | null {
  if (kind === 'site') return { kind };
  if (kind === 'type') return { kind, type: choices.types[0]!.id };
  if (kind === 'term') return choices.terms[0] ? { kind, termId: choices.terms[0].id } : null;
  return choices.entries[0] ? { kind, ids: [choices.entries[0].id] } : null;
}

function Options({ choices }: { choices: Choice[] }) {
  return <>{choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.title}</option>)}</>;
}

function RuleList({ label, rules, choices, onChange }: {
  label: string;
  rules: TemplateRule[];
  choices: Choices;
  onChange: (rules: TemplateRule[]) => void;
}) {
  const set = (index: number, rule: TemplateRule) => onChange(rules.map((old, i) => (i === index ? rule : old)));

  return (
    <fieldset className="space-y-2 rounded-md border p-2">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {rules.map((rule, index) => (
        <div key={index} className="flex flex-wrap items-start gap-2">
          <select
            aria-label={t('{{label}}: kind of rule', { label: label })}
            className={SELECT}
            value={rule.kind}
            onChange={(event) => {
              const next = newRule(event.target.value as TemplateRule['kind'], choices);
              if (next) set(index, next);
            }}
          >
            {Object.entries(RULE_LABELS).map(([kind, name]) => (
              <option key={kind} value={kind} disabled={!newRule(kind as TemplateRule['kind'], choices)}>{name}</option>
            ))}
          </select>
          {rule.kind === 'type' && (
            <select aria-label={t('{{label}}: content type', { label: label })} className={SELECT} value={rule.type} onChange={(event) => set(index, { kind: 'type', type: event.target.value })}>
              <Options choices={choices.types} />
            </select>
          )}
          {rule.kind === 'term' && (
            <select aria-label={t('{{label}}: category or tag', { label: label })} className={SELECT} value={rule.termId} onChange={(event) => set(index, { kind: 'term', termId: event.target.value })}>
              <Options choices={choices.terms} />
            </select>
          )}
          {rule.kind === 'entries' && (
            <select
              multiple
              aria-label={t('{{label}}: pages or entries', { label: label })}
              className="max-h-32 min-w-48 rounded-md border bg-background p-1 text-sm"
              value={rule.ids}
              onChange={(event) => {
                const ids = Array.from(event.target.selectedOptions, (option) => option.value);
                if (ids.length) set(index, { kind: 'entries', ids });
              }}
            >
              <Options choices={choices.entries} />
            </select>
          )}
          <Button type="button" variant="ghost" size="sm" aria-label={t('Remove rule from {{label}}', { label: label })} onClick={() => onChange(rules.filter((_, i) => i !== index))}>
            {t('Remove')}
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rules, { kind: 'site' }])}>
        {t('Add rule')}
      </Button>
    </fieldset>
  );
}

export function ConditionsEditor({ value, onChange }: {
  value: TemplateConditions | null;
  onChange: (value: TemplateConditions) => void;
}) {
  const choices = useChoices();
  const current = value ?? { include: [], exclude: [] };

  return (
    <div className="space-y-2">
      <RuleList label={t('Use for')} rules={current.include} choices={choices} onChange={(include) => onChange({ ...current, include })} />
      <RuleList label={t('Except')} rules={current.exclude} choices={choices} onChange={(exclude) => onChange({ ...current, exclude })} />
      <p className="text-xs text-muted-foreground">
        {t('Without a rule under "Use for" it applies to the whole site. The most specific template wins.')}
      </p>
    </div>
  );
}
