import { Check, Circle } from 'lucide-react';
import { PASSWORD_RULES } from '@pagepress/types';
import { cn } from '@/lib/utils';
import { t } from '@/i18n';

/** The password rules, ticked off while typing */
export function PasswordRules({ id, password }: { id: string; password: string }) {
  return (
    <ul id={id} aria-label={t('Password rules')} className="mt-2 space-y-1 text-xs">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(password);
        const Icon = met ? Check : Circle;
        return (
          <li key={rule.label} className={cn('flex items-center gap-2', met ? 'text-foreground' : 'text-muted-foreground')}>
            <Icon aria-hidden className="h-3 w-3 shrink-0" />
            {rule.label}
            <span className="sr-only">{met ? t(': done') : t(': missing')}</span>
          </li>
        );
      })}
    </ul>
  );
}
