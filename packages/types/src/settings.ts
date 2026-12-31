// PagePress v0.0.36 - 2026-12-30
// The only definition of the site settings. The API validates with it, the admin builds its form on it.
// Every field needs an example: the tests save it and read it back

import { z } from 'zod';
import { MEDIA_KINDS } from './media.js';
import { BLOG_BASE_PATH, isReservedAddress } from './addresses.js';
import { isTimeZone } from './time.js';
import { LANGUAGE_CODE, MISSING_TRANSLATION } from './languages.js';

export const SOCIAL_NETWORKS = ['facebook', 'twitter', 'instagram', 'linkedin', 'youtube'] as const;
export type SocialNetwork = typeof SOCIAL_NETWORKS[number];

export const SOCIAL_LABELS: Record<SocialNetwork, string> = {
  facebook: 'Facebook',
  twitter: 'Twitter / X',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
};

const WEB_URL = z.url({ protocol: /^https?$/ });
const HTTPS_URL = z.url({ protocol: /^https$/ });
const UPLOAD_PATH = /^\/uploads\/[^\s"'<>\\]+$/;

/** Empty, or what `test` accepts */
function optional(test: (value: string) => boolean, message: string) {
  return z.string().refine((value) => value === '' || test(value), message);
}

/** Empty, or a full http(s) address */
const webUrl = optional(
  (value) => WEB_URL.safeParse(value).success,
  'Enter a full address starting with https://',
);

/** Empty, an uploaded file, or an https address */
const imageUrl = optional(
  (value) => UPLOAD_PATH.test(value) || HTTPS_URL.safeParse(value).success,
  'Choose an uploaded file, or enter an address starting with https://',
);

export const GOOGLE_ANALYTICS_ID = /^(G|UA|GT|AW)-[A-Z0-9-]{4,30}$/i;

const socialLinks = z.strictObject({
  facebook: webUrl,
  twitter: webUrl,
  instagram: webUrl,
  linkedin: webUrl,
  youtube: webUrl,
});

export const settingsShape = {
  // General
  siteTitle: z.string().min(1, 'Site title is required').max(255)
    .meta({ example: 'Acme "Best" Site' }),
  siteDescription: z.string().max(1000, 'At most 1000 characters')
    .meta({ example: 'What Acme does' }),
  siteUrl: webUrl.meta({ example: 'https://acme.example' }),
  language: z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i, 'Enter a language code such as en or de-AT')
    .meta({ example: 'de-AT' }),
  /** More languages, with addresses such as /en/about. Empty for a site with one language */
  languages: z.array(z.string().regex(LANGUAGE_CODE, 'Enter a language code such as en or pt-BR')).max(30)
    .meta({ example: ['en'] }),
  missingTranslation: z.enum(MISSING_TRANSLATION)
    .meta({ example: 'fallback' }),
  /** For scheduled pages and the daily backup */
  timezone: z.string().max(100).refine(isTimeZone, 'Enter a time zone such as Europe/Vienna')
    .meta({ example: 'Europe/Vienna' }),
  /** Daily backups that are kept. 0 switches the daily backup off */
  backupKeep: z.number().int('Enter a whole number').min(0).max(365)
    .meta({ example: 3 }),
  /** Not stored as a setting: it is the page marked as homepage */
  homepageId: z.string().max(100).meta({ example: '' }),

  // Branding
  logoUrl: imageUrl.meta({ example: '/uploads/logo.png' }),
  faviconUrl: imageUrl.meta({ example: 'https://acme.example/favicon.png' }),
  socialImageUrl: imageUrl.meta({ example: '/uploads/social.jpg' }),

  // SEO
  titleTemplate: z.string().max(200).refine((value) => value.includes('%page%'), 'The template must contain %page%')
    .meta({ example: '%page% - %site%' }),
  allowIndexing: z.boolean().meta({ example: false }),
  /** Where posts live: a post with the slug `hello` is at `<blogBasePath>/hello` */
  blogBasePath: z.string().max(100)
    .refine((value) => BLOG_BASE_PATH.test(value), 'Enter a path such as /blog, with lower case letters, numbers and hyphens')
    .refine((value) => !isReservedAddress(value), 'This address is reserved by PagePress')
    .meta({ example: '/news' }),

  // Media
  mediaMaxUploadMb: z.number().int('Enter a whole number of megabytes').min(1, 'At least 1 MB').max(100, 'At most 100 MB')
    .meta({ example: 10 }),
  mediaAllowedKinds: z.array(z.enum(MEDIA_KINDS)).min(1, 'Allow at least one kind of file')
    .meta({ example: ['image', 'document'] }),

  // Social
  socialLinks: socialLinks.meta({
    example: {
      facebook: 'https://facebook.com/acme',
      twitter: 'https://x.com/acme',
      instagram: 'https://instagram.com/acme',
      linkedin: 'https://linkedin.com/company/acme',
      youtube: 'https://youtube.com/@acme',
    },
  }),

  // Code
  googleAnalyticsId: optional(
    (value) => GOOGLE_ANALYTICS_ID.test(value),
    'Enter a measurement ID such as G-XXXXXXXXXX',
  ).meta({ example: 'G-ABC123DEF4' }),

  // Consent banner: the texts of the block. A technical base, not legal advice
  consentTitle: z.string().max(200).meta({ example: 'Your privacy' }),
  consentText: z.string().max(2000).meta({ example: 'We use cookies.' }),
  consentAcceptLabel: z.string().min(1).max(60).meta({ example: 'Accept all' }),
  consentRejectLabel: z.string().min(1).max(60).meta({ example: 'Only necessary' }),
  consentSettingsLabel: z.string().min(1).max(60).meta({ example: 'Privacy settings' }),
  consentPolicyUrl: optional(
    (value) => /^\/(?!\/)[^\s"'<>\\]*$/.test(value) || WEB_URL.safeParse(value).success,
    'Enter an address starting with https:// or /',
  ).meta({ example: '/privacy' }),
};

export type SettingsKey = keyof typeof settingsShape;
export type SiteSettings = { [K in SettingsKey]: z.output<typeof settingsShape[K]> };

/** What `PUT /settings` accepts */
export const updateSettingsSchema = z.strictObject(settingsShape).partial();
export type SettingsUpdate = z.output<typeof updateSettingsSchema>;

export const DEFAULT_SETTINGS: SiteSettings = {
  siteTitle: 'My PagePress Site',
  siteDescription: 'A website built with PagePress',
  siteUrl: '',
  language: 'en',
  languages: [],
  missingTranslation: 'hide',
  timezone: 'UTC',
  backupKeep: 7,
  homepageId: '',
  logoUrl: '',
  faviconUrl: '',
  socialImageUrl: '',
  titleTemplate: '%page% | %site%',
  allowIndexing: true,
  blogBasePath: '/blog',
  mediaMaxUploadMb: 10,
  mediaAllowedKinds: [...MEDIA_KINDS],
  socialLinks: { facebook: '', twitter: '', instagram: '', linkedin: '', youtube: '' },
  googleAnalyticsId: '',
  consentTitle: 'Privacy',
  consentText: 'We use cookies. You choose what is allowed besides the necessary ones.',
  consentAcceptLabel: 'Accept all',
  consentRejectLabel: 'Only necessary',
  consentSettingsLabel: 'Privacy settings',
  consentPolicyUrl: '',
};

/** The tabs of the Settings page */
export const SETTINGS_GROUPS = {
  general: ['siteTitle', 'siteDescription', 'siteUrl', 'language', 'languages', 'missingTranslation', 'timezone', 'homepageId', 'backupKeep'],
  branding: ['logoUrl', 'faviconUrl', 'socialImageUrl'],
  seo: ['titleTemplate', 'allowIndexing', 'blogBasePath'],
  media: ['mediaMaxUploadMb', 'mediaAllowedKinds'],
  social: ['socialLinks'],
  consent: ['consentTitle', 'consentText', 'consentAcceptLabel', 'consentRejectLabel', 'consentSettingsLabel', 'consentPolicyUrl'],
  code: ['googleAnalyticsId'],
} as const satisfies Record<string, readonly SettingsKey[]>;

export type SettingsGroup = keyof typeof SETTINGS_GROUPS;

/** These put code on every page, so changing them needs code.write */
export const CODE_SETTINGS: readonly SettingsKey[] = SETTINGS_GROUPS.code;
