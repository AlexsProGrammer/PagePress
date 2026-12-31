// Email: server settings, the editable texts of the templates, and what the admin lists

import { z } from 'zod';

export const EMAIL_TEMPLATES = ['passwordReset', 'invite', 'emailConfirm', 'emailChanged', 'memberConfirm', 'memberReset', 'memberInvite', 'memberEmail', 'memberApproved', 'test'] as const;
export type EmailTemplateName = typeof EMAIL_TEMPLATES[number];

export const EMAIL_TEMPLATE_LABELS: Record<EmailTemplateName, string> = {
  passwordReset: 'Password reset',
  invite: 'Invite',
  emailConfirm: 'Confirm a new email address',
  emailChanged: 'Notice to the old email address',
  memberConfirm: 'Members: confirm the email address',
  memberReset: 'Members: new password',
  memberInvite: 'Members: invitation',
  memberEmail: 'Members: confirm a new email address',
  memberApproved: 'Members: account approved',
  test: 'Test email',
};

/** What can be used as `{{name}}` in the texts. A line with only `{{link}}` becomes a button */
export const EMAIL_VARIABLES: Record<EmailTemplateName, readonly string[]> = {
  passwordReset: ['siteName', 'username', 'link'],
  invite: ['siteName', 'inviter', 'link'],
  emailConfirm: ['siteName', 'username', 'email', 'link'],
  emailChanged: ['siteName', 'username', 'email'],
  memberConfirm: ['siteName', 'username', 'link'],
  memberReset: ['siteName', 'username', 'link'],
  memberInvite: ['siteName', 'link'],
  memberEmail: ['siteName', 'username', 'email', 'link'],
  memberApproved: ['siteName', 'username', 'link'],
  test: ['siteName'],
};

export interface EmailText {
  subject: string;
  body: string;
}

export const DEFAULT_EMAIL_TEXTS: Record<EmailTemplateName, EmailText> = {
  passwordReset: {
    subject: 'Set a new password for {{siteName}}',
    body: 'Hello {{username}},\n\nsomebody asked for a new password for your account. The link works once, for 60 minutes.\n\n{{link}}\n\nIf it was not you, ignore this email.',
  },
  invite: {
    subject: 'You are invited to {{siteName}}',
    body: 'Hello,\n\n{{inviter}} invites you to work on {{siteName}}. Create your account here:\n\n{{link}}',
  },
  emailConfirm: {
    subject: 'Confirm your new email address for {{siteName}}',
    body: 'Hello {{username}},\n\nconfirm that {{email}} is your new email address. The link works once, for 60 minutes.\n\n{{link}}',
  },
  emailChanged: {
    subject: 'Your email address for {{siteName}} is being changed',
    body: 'Hello {{username}},\n\na change of your email address to {{email}} was requested. If it was not you, change your password now.',
  },
  memberConfirm: {
    subject: 'Confirm your email address for {{siteName}}',
    body: 'Hello {{username}},\n\nconfirm your email address to finish your account. The link works once, for 60 minutes.\n\n{{link}}\n\nIf it was not you, ignore this email.',
  },
  memberReset: {
    subject: 'Set a new password for {{siteName}}',
    body: 'Hello {{username}},\n\nsomebody asked for a new password for your account. The link works once, for 60 minutes.\n\n{{link}}\n\nIf it was not you, ignore this email.',
  },
  memberInvite: {
    subject: 'You are invited to {{siteName}}',
    body: 'Hello,\n\nyou are invited to create an account on {{siteName}}. The link works once, for 7 days.\n\n{{link}}',
  },
  memberEmail: {
    subject: 'Confirm your new email address for {{siteName}}',
    body: 'Hello {{username}},\n\nconfirm that {{email}} is your new email address. The link works once, for 60 minutes.\n\n{{link}}',
  },
  memberApproved: {
    subject: 'Your account on {{siteName}} is ready',
    body: 'Hello {{username}},\n\nyour account was approved. You can log in now.\n\n{{link}}',
  },
  test: {
    subject: 'Test email from {{siteName}}',
    body: 'Hello,\n\nemail from {{siteName}} works.',
  },
};

export const emailTextSchema = z.strictObject({
  subject: z.string().trim().min(1, 'A subject is required').max(200),
  body: z.string().trim().min(1, 'A text is required').max(5000),
});

export const smtpSchema = z.strictObject({
  host: z.string().trim().max(255),
  port: z.number().int().min(1).max(65535),
  /** TLS from the start, usually port 465. Otherwise the connection is upgraded with STARTTLS */
  secure: z.boolean(),
  user: z.string().max(255),
  from: z.union([z.literal(''), z.email().max(255)]),
  fromName: z.string().max(100),
  /** Left out: the stored one stays. Empty: it is removed */
  password: z.string().max(500).optional(),
});
export type SmtpInput = z.output<typeof smtpSchema>;

/** What the browser gets: never the password, only whether there is one */
export interface SmtpView extends Omit<SmtpInput, 'password'> {
  hasPassword: boolean;
}

export const DEFAULT_SMTP: SmtpView = {
  host: '', port: 587, secure: false, user: '', from: '', fromName: '', hasPassword: false,
};

export type EmailStatus = 'queued' | 'sent' | 'captured' | 'failed';

export interface EmailLogEntry {
  id: string;
  recipient: string;
  subject: string;
  status: EmailStatus;
  error: string | null;
  createdAt: string;
  /** Whether the text was kept, which only happens outside production */
  hasContent: boolean;
}

export interface FailedJob {
  id: string;
  type: string;
  error: string | null;
  failedAt: string;
}
