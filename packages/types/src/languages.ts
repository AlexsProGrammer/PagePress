// Several languages: one page, entry, menu, global element or term per language, connected by a group.
// The main language is stored as an empty locale, so existing content belongs to it without a change

/** A language such as `de` or `pt-BR` */
export const LANGUAGE_CODE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/** What happens with an address that has no translation */
export const MISSING_TRANSLATION = ['hide', 'fallback'] as const;
export type MissingTranslation = (typeof MISSING_TRANSLATION)[number];

/** The kinds of content that can be translated */
export const TRANSLATABLE_KINDS = ['page', 'entry', 'menu', 'element', 'term'] as const;
export type TranslatableKind = (typeof TRANSLATABLE_KINDS)[number];

export interface LanguageSettings {
  /** The main language */
  language: string;
  /** The other languages. Empty means a site with one language */
  languages: string[];
  missingTranslation: MissingTranslation;
}

/** The language a request is answered in */
export interface SiteLanguage {
  /** As stored with content: empty for the main language */
  locale: string;
  /** The `lang` attribute, such as `de-AT` */
  tag: string;
  /** In front of the addresses: empty, or `/en` */
  prefix: string;
  /** Whether the site has more than one language */
  multilingual: boolean;
  /** Show the main language where a translation is missing */
  fallback: boolean;
}

export const languagePrefix = (locale: string) => (locale ? `/${locale.toLowerCase()}` : '');

export const mainLanguage = (settings: LanguageSettings): SiteLanguage => languageOf(settings, '');

export function languageOf(settings: LanguageSettings, locale: string): SiteLanguage {
  return {
    locale,
    tag: locale || settings.language,
    prefix: languagePrefix(locale),
    multilingual: settings.languages.length > 0,
    fallback: settings.missingTranslation === 'fallback',
  };
}

/** The other languages, without one that is the main language */
export const extraLanguages = (settings: LanguageSettings): string[] =>
  [...new Set(settings.languages)].filter((code) => code.toLowerCase() !== settings.language.toLowerCase());

/** The language of an address, and the address without its prefix */
export function splitLanguage(settings: LanguageSettings, pathname: string): { locale: string; rest: string } {
  const first = pathname.split('/')[1]?.toLowerCase() ?? '';
  const locale = extraLanguages(settings).find((code) => code.toLowerCase() === first) ?? '';
  return { locale, rest: locale ? pathname.slice(first.length + 1) || '/' : pathname };
}

const RTL = ['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'ks', 'ps', 'sd', 'ug', 'ur', 'yi'];

export const isRightToLeft = (tag: string) => RTL.includes(tag.split('-')[0]!.toLowerCase());

/** The name of a language in that language, such as `Deutsch` */
export function languageName(tag: string): string {
  try {
    const name = new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag;
    return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
  } catch {
    return tag;
  }
}

// ─── Texts of the system ───────────────────────────────────────────────

/** What PagePress itself writes on the public site. The English text is the key */
const GERMAN: Record<string, string> = {
  'Load more': 'Mehr laden',
  'Tick this box': 'Setzen Sie hier ein Häkchen',
  'This kind of file is not allowed': 'Diese Dateiart ist nicht erlaubt',
  "Check the form": "Prüfen Sie das Formular",
  "This form does not exist any more. Reload the page.": "Dieses Formular gibt es nicht mehr. Laden Sie die Seite neu.",
  "This form must be sent as form data.": "Dieses Formular muss als Formulardaten gesendet werden.",
  "Too many messages. Please try again later.": "Zu viele Nachrichten. Bitte versuchen Sie es später erneut.",
  "Files cannot be received at the moment.": "Dateien können zurzeit nicht empfangen werden.",
  "Email": "E-Mail",
  "Password": "Passwort",
  "Name": "Name",
  "New password": "Neues Passwort",
  "Current password": "Aktuelles Passwort",
  "You are logged in as": "Angemeldet als",
  "Forgot your password?": "Passwort vergessen?",
  "Create an account": "Konto anlegen",
  "Registration is only possible with an invitation.": "Eine Registrierung ist nur mit Einladung möglich.",
  "Leave this empty": "Bitte leer lassen",
  "Check your email: we sent you a link to finish.": "Prüfen Sie Ihre E-Mails: Wir haben Ihnen einen Link zum Abschließen gesendet.",
  "Your account is ready. You can log in now.": "Ihr Konto ist bereit. Sie können sich jetzt anmelden.",
  "Your email address is confirmed. You can log in now.": "Ihre E-Mail-Adresse ist bestätigt. Sie können sich jetzt anmelden.",
  "Your email address is confirmed. Your account is waiting for approval.": "Ihre E-Mail-Adresse ist bestätigt. Ihr Konto wartet auf die Freigabe.",
  "If there is an account with this address, we sent a link to it.": "Falls es ein Konto mit dieser Adresse gibt, haben wir ihr einen Link gesendet.",
  "Your password is changed. You can log in now.": "Ihr Passwort wurde geändert. Sie können sich jetzt anmelden.",
  "Check your new address: we sent you a link to confirm it.": "Prüfen Sie Ihre neue Adresse: Wir haben Ihnen einen Bestätigungslink gesendet.",
  "The email or password is wrong, or the account is not active yet.": "E-Mail oder Passwort ist falsch, oder das Konto ist noch nicht aktiv.",
  "Too many attempts. Please try again later.": "Zu viele Versuche. Bitte versuchen Sie es später erneut.",
  "The password is wrong or too weak: use at least 8 characters with upper case, lower case and a number.": "Das Passwort ist falsch oder zu schwach: mindestens 8 Zeichen mit Groß- und Kleinbuchstaben und einer Zahl.",
  "There is already an account with this address. Log in instead.": "Zu dieser Adresse gibt es bereits ein Konto. Bitte melden Sie sich an.",
  "The page was open too long. Please try again.": "Die Seite war zu lange geöffnet. Bitte versuchen Sie es erneut.",
  'Pages': 'Seiten',
  'Previous': 'Zurück',
  'Next': 'Weiter',
  'Back': 'Zurück',
  'Page not found': 'Seite nicht gefunden',
  "The page you're looking for doesn't exist.": 'Die gesuchte Seite gibt es nicht.',
  'Go Home': 'Zur Startseite',
  'Search': 'Suche',
  'Search results for “{q}”': 'Suchergebnisse für „{q}“',
  'Language': 'Sprache',
  'Yes': 'Ja',
  'No': 'Nein',
  'Title': 'Titel',
  'Date': 'Datum',
  '{label} (ascending)': '{label} (aufsteigend)',
  '{label} (descending)': '{label} (absteigend)',
  'Home': 'Startseite',
  'Log in': 'Anmelden',
  'Log out': 'Abmelden',
  'Create account': 'Konto anlegen',
  'Send link': 'Link senden',
  'Save': 'Speichern',
  'Send': 'Senden',
  'Saved.': 'Gespeichert.',
  'Check what you entered.': 'Prüfen Sie Ihre Eingaben.',
  'You may not do that.': 'Das ist Ihnen nicht erlaubt.',
  'Registration is not open.': 'Die Registrierung ist nicht geöffnet.',
  'This link is not valid any more.': 'Dieser Link ist nicht mehr gültig.',
  'Your account is deleted.': 'Ihr Konto wurde gelöscht.',
  'Your email address is changed.': 'Ihre E-Mail-Adresse wurde geändert.',
  'This field is required': 'Dieses Feld ist erforderlich',
  'Enter a valid email address': 'Geben Sie eine gültige E-Mail-Adresse ein',
  'Enter a valid phone number': 'Geben Sie eine gültige Telefonnummer ein',
  'Enter a number': 'Geben Sie eine Zahl ein',
  'Enter a date': 'Geben Sie ein Datum ein',
  'Choose one of the list': 'Wählen Sie einen Eintrag aus der Liste',
  'The message could not be sent.': 'Die Nachricht konnte nicht gesendet werden.',
  'Thank you, your message has been sent.': 'Vielen Dank, Ihre Nachricht wurde gesendet.',
};

export const SYSTEM_TEXTS: Readonly<Record<string, Readonly<Record<string, string>>>> = { de: GERMAN };

/** A text of the system in a language. Unknown texts and languages stay English */
export function systemText(tag: string | undefined, english: string, values: Record<string, string> = {}): string {
  const text = (tag && SYSTEM_TEXTS[tag.split('-')[0]!.toLowerCase()]?.[english]) || english;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

/** One language of a thing that can be translated. `id` is null while there is none */
export interface Translation {
  locale: string;
  tag: string;
  name: string;
  id: string | null;
  title: string;
  published: boolean;
  /** The original has changed since the translation was made */
  outdated: boolean;
}

/** The languages the admin is translated into */
export const ADMIN_LANGUAGES = ['en', 'de'] as const;
export type AdminLanguage = (typeof ADMIN_LANGUAGES)[number];
