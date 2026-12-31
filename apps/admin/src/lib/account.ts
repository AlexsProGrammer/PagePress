// A new account, as the setup and the invite form hold it

import { PASSWORD_RULES, USERNAME_PATTERN } from '@pagepress/types';
import { t } from '@/i18n';

export interface Account {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export const EMPTY_ACCOUNT: Account = { username: '', email: '', password: '', confirmPassword: '' };

/** What the browser does not check by itself. Null if the account can be sent */
export function accountProblem({ username, password, confirmPassword }: Account): string | null {
  if (!USERNAME_PATTERN.test(username)) return t('Username can only contain letters, numbers, underscores, and hyphens');
  const broken = PASSWORD_RULES.find((rule) => !rule.test(password));
  if (broken) return broken.error;
  return password === confirmPassword ? null : t('Passwords do not match');
}
