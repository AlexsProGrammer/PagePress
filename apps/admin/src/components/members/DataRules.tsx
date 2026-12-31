// What members and visitors may do with the entries of a type

import { useQuery } from '@tanstack/react-query';
import { dataAccessSchema, MEMBER_FIELD_TYPES, type DataAccess, type DataWho, type FieldDefinition } from '@pagepress/types';
import { api } from '@/api';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { t } from '@/i18n';

const ACTIONS = [
  { key: 'read', label: t('See entries'), fallback: 'everyone' },
  { key: 'create', label: t('Create entries'), fallback: 'nobody' },
  { key: 'update', label: t('Change entries'), fallback: 'nobody' },
  { key: 'delete', label: t('Delete entries'), fallback: 'nobody' },
] as const;

const WHO: Record<DataWho, string> = {
  nobody: t('Nobody'), everyone: t('Everyone'), members: t('All members'), group: t('One group'), owner: t('Only the owner'),
};

const SELECT = 'h-9 rounded-md border bg-background px-2 text-sm';

export function DataRules({ value, fields, onChange }: {
  value: DataAccess | undefined;
  fields: FieldDefinition[];
  onChange: (value: DataAccess) => void;
}) {
  const groups = useQuery({ queryKey: ['access-groups'], queryFn: async () => (await api.access.groups()).groups });
  const rules = value ?? dataAccessSchema.parse({});
  const writable = [{ key: 'title', label: t('Title') }, ...fields.filter((field) => field.key && MEMBER_FIELD_TYPES.includes(field.type))];

  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{t('What members may do')}</legend>
      {ACTIONS.map((action) => {
        const rule = rules[action.key] ?? { who: action.fallback };
        const choices = (Object.keys(WHO) as DataWho[])
          // Nobody owns an entry before it exists, and changes need an account
          .filter((who) => (action.key === 'read' ? true : who !== 'everyone') && (action.key === 'create' ? who !== 'owner' : true));
        return (
          <div key={action.key} className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`rule-${action.key}`} className="w-32">{action.label}</Label>
            <select id={`rule-${action.key}`} className={SELECT} value={rule.who}
              onChange={(event) => onChange({ ...rules, [action.key]: { who: event.target.value as DataWho } })}>
              {choices.map((who) => <option key={who} value={who}>{WHO[who]}</option>)}
            </select>
            {rule.who === 'group' && (
              <select aria-label={t('Group for: {{label}}', { label: action.label })} className={SELECT} value={rule.group ?? ''}
                onChange={(event) => onChange({ ...rules, [action.key]: { who: 'group', group: event.target.value || undefined } })}>
                <option value="">{t('Choose a group')}</option>
                {groups.data?.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </select>
            )}
          </div>
        );
      })}
      <fieldset className="flex flex-wrap gap-3">
        <legend className="text-sm">{t('Fields members may fill in. All others are refused.')}</legend>
        {writable.map((field) => (
          <label key={field.key} className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={rules.writable.includes(field.key)}
              onChange={(event) => onChange({
                ...rules,
                writable: event.target.checked ? [...rules.writable, field.key] : rules.writable.filter((key) => key !== field.key),
              })} />
            {field.label}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={rules.publish} onChange={(event) => onChange({ ...rules, publish: event.target.checked })} />
        {t('Publish entries of members at once')}
      </label>
      <div className="flex items-center gap-2">
        <Label htmlFor="rule-limit">{t('New entries per member and hour')}</Label>
        <Input id="rule-limit" type="number" min={1} max={1000} className="w-24" value={rules.limitPerHour}
          onChange={(event) => onChange({ ...rules, limitPerHour: Math.min(1000, Math.max(1, Math.round(Number(event.target.value)) || 1)) })} />
      </div>
    </fieldset>
  );
}
