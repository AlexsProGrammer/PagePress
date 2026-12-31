// The rules for user names and passwords. The API checks them, the admin shows them while typing

export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_RULES = [
  { label: 'At least 8 characters', error: 'Password must be at least 8 characters', test: (value: string) => value.length >= 8 },
  { label: 'A lowercase letter', error: 'Password must contain at least one lowercase letter', test: (value: string) => /[a-z]/.test(value) },
  { label: 'An uppercase letter', error: 'Password must contain at least one uppercase letter', test: (value: string) => /[A-Z]/.test(value) },
  { label: 'A number', error: 'Password must contain at least one number', test: (value: string) => /[0-9]/.test(value) },
] as const;

export const USERNAME_PATTERN = /^[a-zA-Z0-9_-]+$/;
