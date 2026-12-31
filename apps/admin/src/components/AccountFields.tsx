// The fields of a new account, for the setup and for an invite

import { PASSWORD_MAX_LENGTH } from '@pagepress/types';
import type { Account } from '@/lib/account';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordRules } from './PasswordRules';
import { t } from '@/i18n';

export function AccountFields({ value, onChange, fixedEmail = false }: {
  value: Account;
  onChange: (value: Account) => void;
  /** An invite can be for one address only */
  fixedEmail?: boolean;
}) {
  const field = (name: keyof Account) => ({
    id: name,
    value: value[name],
    required: true,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [name]: event.target.value }),
  });

  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="username">{t('Username')}</Label>
        <Input {...field('username')} minLength={3} maxLength={50} autoComplete="username" />
        <p className="text-xs text-muted-foreground">{t('3-50 characters. Letters, numbers, underscores, and hyphens only.')}</p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="email">{t('Email Address')}</Label>
        <Input {...field('email')} type="email" readOnly={fixedEmail} autoComplete="email" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="password">{t('Password')}</Label>
        <Input {...field('password')} type="password" maxLength={PASSWORD_MAX_LENGTH} autoComplete="new-password" aria-describedby="password-rules" />
        <PasswordRules id="password-rules" password={value.password} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="confirmPassword">{t('Confirm Password')}</Label>
        <Input {...field('confirmPassword')} type="password" autoComplete="new-password" />
      </div>
    </>
  );
}
