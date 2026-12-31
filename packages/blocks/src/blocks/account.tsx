// The blocks of visitor accounts: login, registration, forgotten password, profile and logout.
// They are plain HTML forms for /pp-account, so they work without JavaScript

import { z } from 'zod';
import { defineBlock, type BlockRules, type ViewProps } from '../define.js';
import { textProp } from '../values.js';

const common = { className: '', advancedStyling: {}, pseudoStateStyling: {}, metadata: undefined };

export interface AccountFieldData {
  key: string;
  type: string;
  label: string;
  required?: boolean;
  options?: ReadonlyArray<{ value: string; label: string }>;
}

/** What the server knows. The builder has none of it */
export interface AccountData {
  personal: true;
  member: { name: string; email: string; profile: Readonly<Record<string, unknown>> } | null;
  csrf: string;
  registration: 'closed' | 'invite' | 'approval' | 'open';
  fields: AccountFieldData[];
  /** Codes of the address, never text from it */
  notice: string;
  error: string;
  invite: string;
  resetToken: string;
  next: string;
  back: string;
}

/** Only these texts can be shown, so that a link cannot put words on the page */
const NOTICES: Record<string, string> = {
  'check-mail': 'Check your email: we sent you a link to finish.',
  registered: 'Your account is ready. You can log in now.',
  confirmed: 'Your email address is confirmed. You can log in now.',
  approval: 'Your email address is confirmed. Your account is waiting for approval.',
  'reset-sent': 'If there is an account with this address, we sent a link to it.',
  reset: 'Your password is changed. You can log in now.',
  saved: 'Saved.',
  'email-sent': 'Check your new address: we sent you a link to confirm it.',
  'email-changed': 'Your email address is changed.',
  deleted: 'Your account is deleted.',
  created: 'Saved.',
};
const ERRORS: Record<string, string> = {
  login: 'The email or password is wrong, or the account is not active yet.',
  'too-many': 'Too many attempts. Please try again later.',
  password: 'The password is wrong or too weak: use at least 8 characters with upper case, lower case and a number.',
  link: 'This link is not valid any more.',
  closed: 'Registration is not open.',
  exists: 'There is already an account with this address. Log in instead.',
  csrf: 'The page was open too long. Please try again.',
  refused: 'You may not do that.',
  input: 'Check what you entered.',
};

type Text = (english: string) => string;
const same: Text = (english) => english;

export function Messages({ notice, error, text = same }: { notice?: string; error?: string; text?: Text }) {
  return (
    <>
      {notice && Object.hasOwn(NOTICES, notice) && <p className="pp-form-message" role="status">{text(NOTICES[notice]!)}</p>}
      {error && Object.hasOwn(ERRORS, error) && <p className="pp-form-failure" role="alert">{text(ERRORS[error]!)}</p>}
    </>
  );
}

export function Input({ name, label, type = 'text', value, required = true, autoComplete }: {
  name: string; label: string; type?: string; value?: string; required?: boolean; autoComplete?: string;
}) {
  return (
    <label className="pp-account-field">
      <span>{label}</span>
      {type === 'longtext'
        ? <textarea name={name} defaultValue={value} required={required} rows={6} />
        : <input name={name} type={type} defaultValue={value} required={required} autoComplete={autoComplete} />}
    </label>
  );
}

export function FieldInput({ field, value, name }: { field: AccountFieldData; value: unknown; name: string }) {
  const text = value === undefined || value === null ? '' : String(value);
  if (field.type === 'select') {
    return (
      <label className="pp-account-field">
        <span>{field.label}</span>
        <select name={name} defaultValue={text} required={field.required}>
          <option value="">–</option>
          {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    );
  }
  if (field.type === 'switch') {
    return (
      <label className="pp-account-check">
        <input type="checkbox" name={name} value="yes" defaultChecked={value === true} />
        <span>{field.label}</span>
      </label>
    );
  }
  const type = field.type === 'longtext' || field.type === 'number' || field.type === 'date' ? field.type : 'text';
  return <Input name={name} label={field.label} type={type} value={text} required={!!field.required} />;
}

/** A form of /pp-account. `_back` brings the visitor back with a message, `_csrf` proves a member */
export function AccountForm({ action, data, button, children, next }: {
  action: string; data: AccountData | undefined; button: string; children?: React.ReactNode; next?: boolean;
}) {
  return (
    <form className="pp-form pp-account-form" method="post" action={data ? `/pp-account/${action}` : undefined}>
      {data && <input type="hidden" name="_back" value={data.back} />}
      {data?.csrf && <input type="hidden" name="_csrf" value={data.csrf} />}
      {data && next && data.next && <input type="hidden" name="next" value={data.next} />}
      {children}
      <button type="submit" className="pp-account-button">{button}</button>
    </form>
  );
}

export const accountCss = {
  root: {},
  parts: {
    ' .pp-account-form': { display: 'flex', 'flex-direction': 'column', gap: '12px', 'margin-bottom': '24px', 'max-width': '420px' },
    ' .pp-account-field': { display: 'flex', 'flex-direction': 'column', gap: '4px' },
    ' .pp-account-field input, .pp-account-field textarea, .pp-account-field select': {
      padding: '8px 10px', border: '1px solid #cbd5e1', 'border-radius': '6px', font: 'inherit', background: '#fff', color: '#111827',
    },
    ' .pp-account-button': {
      padding: '10px 16px', border: '0', 'border-radius': '6px', background: 'var(--color-primary, #2563eb)', color: '#fff', cursor: 'pointer', 'align-self': 'flex-start',
    },
    ' .pp-form-message': { padding: '10px', background: '#ecfdf5', color: '#065f46' },
    ' .pp-form-failure': { padding: '10px', background: '#fef2f2', color: '#991b1b' },
  },
} satisfies BlockRules;

const dataOf = (data: unknown) => data as AccountData | undefined;

function accountBlock(
  name: string, label: string, icon: string, id: string, description: string, View: (props: ViewProps & { data?: unknown }) => React.ReactNode,
) {
  return defineBlock({
    name, version: 1, label, icon, category: 'forms',
    palette: { id, description },
    defaults: { buttonLabel: '', ...common },
    schema: z.object({ buttonLabel: z.string() }),
    controls: { buttonLabel: { type: 'text', label: 'Text of the button' } },
    accepts: false,
    css: () => accountCss,
    load: async (props, ctx) => ctx.source?.('account', props),
    View,
  });
}

export const LoginForm = accountBlock('LoginForm', 'Member Login', 'LogIn', 'member-login', 'Members log in', ({ props, attrs, overlay, data: raw, env }) => {
  const data = dataOf(raw);
  const t = env.text ?? same;
  return (
    <div {...attrs}>
      {overlay}
      <Messages notice={data?.notice} error={data?.error} text={env.text} />
      {data?.member ? <p>{t('You are logged in as')} {data.member.name}.</p> : (
        <>
          <AccountForm action="login" data={data} button={textProp(props.buttonLabel, '') || t('Log in')} next>
            <Input name="email" label={t('Email')} type="email" autoComplete="email" />
            <Input name="password" label={t('Password')} type="password" autoComplete="current-password" />
          </AccountForm>
          <p><a href="/pp-account/forgot">{t('Forgot your password?')}</a>{data && data.registration !== 'closed' && data.registration !== 'invite' && <> · <a href="/pp-account/register">{t('Create an account')}</a></>}</p>
        </>
      )}
    </div>
  );
});

export const RegisterForm = accountBlock('RegisterForm', 'Member Registration', 'UserPlus', 'member-register', 'Visitors create an account', ({ props, attrs, overlay, data: raw, env }) => {
  const data = dataOf(raw);
  const t = env.text ?? same;
  const closed = !!data && !data.invite && (data.registration === 'closed' || data.registration === 'invite');
  return (
    <div {...attrs}>
      {overlay}
      <Messages notice={data?.notice} error={data?.error} text={env.text} />
      {closed ? <p>{t('Registration is only possible with an invitation.')}</p> : data?.member ? <p>{t('You are logged in as')} {data.member.name}.</p> : (
        <AccountForm action="register" data={data} button={textProp(props.buttonLabel, '') || t('Create account')}>
          {data?.invite && <input type="hidden" name="invite" value={data.invite} />}
          <Input name="name" label={t('Name')} autoComplete="name" />
          {!data?.invite && <Input name="email" label={t('Email')} type="email" autoComplete="email" />}
          <Input name="password" label={t('Password')} type="password" autoComplete="new-password" />
          {data?.fields.map((field) => <FieldInput key={field.key} field={field} name={`field_${field.key}`} value={undefined} />)}
        </AccountForm>
      )}
    </div>
  );
});

export const ForgotPasswordForm = accountBlock('ForgotPasswordForm', 'Forgot Password', 'KeyRound', 'member-forgot', 'Ask for a new password, or set one', ({ props, attrs, overlay, data: raw, env }) => {
  const data = dataOf(raw);
  const t = env.text ?? same;
  return (
    <div {...attrs}>
      {overlay}
      <Messages notice={data?.notice} error={data?.error} text={env.text} />
      {data?.resetToken ? (
        <AccountForm action="reset" data={data} button="Set password">
          <input type="hidden" name="token" value={data.resetToken} />
          <Input name="password" label={t('New password')} type="password" autoComplete="new-password" />
        </AccountForm>
      ) : (
        <AccountForm action="forgot" data={data} button={textProp(props.buttonLabel, '') || t('Send link')}>
          <Input name="email" label={t('Email')} type="email" autoComplete="email" />
        </AccountForm>
      )}
    </div>
  );
});

export const ProfileForm = accountBlock('ProfileForm', 'Member Profile', 'UserCog', 'member-profile', 'Members change their details or delete their account', ({ props, attrs, overlay, data: raw, env }) => {
  const data = dataOf(raw);
  const t = env.text ?? same;
  if (data && !data.member) return <div {...attrs}>{overlay}<Messages notice={data.notice} /><p><a href="/pp-account/login">Log in</a> to see your profile.</p></div>;
  return (
    <div {...attrs}>
      {overlay}
      <Messages notice={data?.notice} error={data?.error} text={env.text} />
      <AccountForm action="profile" data={data} button={textProp(props.buttonLabel, '') || t('Save')}>
        <Input name="name" label={t('Name')} value={data?.member?.name} />
        {data?.fields.map((field) => <FieldInput key={field.key} field={field} name={`field_${field.key}`} value={data.member?.profile[field.key]} />)}
      </AccountForm>
      <details>
        <summary>Change email address</summary>
        <AccountForm action="email" data={data} button="Send confirmation">
          <Input name="email" label="New email address" type="email" />
          <Input name="password" label="Your password" type="password" autoComplete="current-password" />
        </AccountForm>
      </details>
      <details>
        <summary>Change password</summary>
        <AccountForm action="password" data={data} button="Change password">
          <Input name="current" label={t('Current password')} type="password" autoComplete="current-password" />
          <Input name="password" label={t('New password')} type="password" autoComplete="new-password" />
        </AccountForm>
      </details>
      <details>
        <summary>Delete account</summary>
        <AccountForm action="delete" data={data} button="Delete my account for good">
          <Input name="password" label="Your password" type="password" autoComplete="current-password" />
        </AccountForm>
      </details>
    </div>
  );
});

export const LogoutButton = accountBlock('LogoutButton', 'Member Logout', 'LogOut', 'member-logout', 'A button to log out', ({ props, attrs, overlay, data: raw, env }) => {
  const data = dataOf(raw);
  const t = env.text ?? same;
  return (
    <div {...attrs}>
      {overlay}
      {(!data || data.member) && <AccountForm action="logout" data={data} button={textProp(props.buttonLabel, '') || t('Log out')} />}
    </div>
  );
});
