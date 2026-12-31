// First start, in three steps: the account, the website, and what to start with.
// All of it is sent at the end, so that there is never a half set up site

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { settingsShape, type SiteStart } from '@pagepress/types';
import { api } from '@/api';
import { useAuthStore } from '@/stores/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthLayout } from '@/components/admin/AuthLayout';
import { AccountFields } from '@/components/AccountFields';
import { StarterOption, VariableFields } from '@/components/starters/Starters';
import { useStarters } from '@/components/starters/useStarters';
import { EMPTY_ACCOUNT, accountProblem } from '@/lib/account';
import { t } from '@/i18n';

const STEPS = [t('Your account'), t('Your website'), t('Your start')] as const;

const STARTS: Array<{ value: SiteStart; label: string; hint: string }> = [
  { value: 'welcome', label: t('Welcome page'), hint: t('A homepage with a heading and a text that you can change') },
  { value: 'empty', label: t('Empty page'), hint: t('A homepage with nothing on it') },
];

/** The browser suggests both, the user can change them */
const browserLanguage = () => (settingsShape.language.safeParse(navigator.language).success ? navigator.language : 'en');

export function SetupPage() {
  const [step, setStep] = useState(0);
  const [setupToken, setSetupToken] = useState('');
  const [account, setAccount] = useState(EMPTY_ACCOUNT);
  const [siteName, setSiteName] = useState('');
  const [language, setLanguage] = useState(browserLanguage);
  const [siteUrl, setSiteUrl] = useState(() => window.location.origin);
  const [startWith, setStartWith] = useState<SiteStart>('welcome');
  const [values, setValues] = useState<Record<string, string>>({});
  const starters = useStarters('page');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { register } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    api.auth.setupStatus()
      // A development server fills it in
      .then((status) => { if (status.setupToken) setSetupToken(status.setupToken); })
      .catch(() => { /* Submitting reports what is wrong */ });
  }, []);

  const problem = (): string | null => {
    if (step === 0) return accountProblem(account);
    if (step === 1) {
      const checked = [settingsShape.language.safeParse(language), settingsShape.siteUrl.safeParse(siteUrl)];
      return checked.find((result) => !result.success)?.error?.issues[0]?.message ?? null;
    }
    return null;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = problem();
    setError(found);
    if (found) return;
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }

    setIsSubmitting(true);
    try {
      await register(account.username, account.email, account.password, {
        setupToken: setupToken.trim(), siteName: siteName.trim() || undefined, language, siteUrl, startWith,
        ...(Object.keys(values).length ? { startValues: values } : {}),
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Setup failed'));
      // The account and the token are on the first step, where most refusals belong
      setStep(0);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout title={t('Setup')} heading={t('Welcome to PagePress')} description={t('Step {{value}} of {{count}}: {{value2}}', { value: step + 1, count: STEPS.length, value2: STEPS[step] })}>
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div role="alert" className="rounded-lg border border-destructive px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {step === 0 && (
          <>
            <div className="space-y-1">
              <Label htmlFor="setupToken">{t('Setup Token')}</Label>
              <Input id="setupToken" value={setupToken} onChange={(e) => setSetupToken(e.target.value)} required autoComplete="off" />
              <p className="text-xs text-muted-foreground">{t('The server printed it in its log when it started.')}</p>
            </div>
            <AccountFields value={account} onChange={setAccount} />
          </>
        )}

        {step === 1 && (
          <>
            <div className="space-y-1">
              <Label htmlFor="siteName">{t('Site Name')}</Label>
              <Input id="siteName" value={siteName} onChange={(e) => setSiteName(e.target.value)} placeholder={t('My Website')} maxLength={100} autoFocus />
            </div>
            <div className="space-y-1">
              <Label htmlFor="language">{t('Language')}</Label>
              <Input id="language" value={language} onChange={(e) => setLanguage(e.target.value)} required />
              <p className="text-xs text-muted-foreground">{t('A code such as en or de-AT.')}</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="siteUrl">{t('Website Address')}</Label>
              <Input id="siteUrl" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t('The address visitors use. You can change all of this later in Settings.')}</p>
            </div>
          </>
        )}

        {step === 2 && (
          <fieldset className="space-y-3">
            <legend className="sr-only">{t('What to start with')}</legend>
            {STARTS.map((option) => (
              <label key={option.value} className="flex cursor-pointer gap-3 rounded-lg border p-4 has-checked:border-primary has-checked:bg-muted">
                <input
                  type="radio"
                  name="startWith"
                  value={option.value}
                  checked={startWith === option.value}
                  onChange={() => setStartWith(option.value)}
                  className="mt-1"
                />
                <span>
                  <span className="block font-medium">{option.label}</span>
                  <span className="block text-sm text-muted-foreground">{option.hint}</span>
                </span>
              </label>
            ))}
            {!!starters.data?.length && <p className="text-sm font-medium">{t('Or a ready made homepage')}</p>}
            <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto">
              {starters.data?.map((s) => (
                <StarterOption key={s.id} name="startWith" value={s.id} checked={startWith === s.id} label={s.name} hint={s.description} previewId={s.id} onSelect={() => setStartWith(s.id as SiteStart)} />
              ))}
            </div>
            {/* The name of the site and your email address are used as they are */}
            <VariableFields starter={starters.data?.find((s) => s.id === startWith)} values={values} onChange={setValues} omit={['company_name', 'email']} />
          </fieldset>
        )}

        <div className="flex gap-3">
          {step > 0 && (
            <Button type="button" variant="outline" onClick={() => { setError(null); setStep(step - 1); }} disabled={isSubmitting}>
              {t('Back')}
            </Button>
          )}
          {/* The key keeps a click on "Continue" from also submitting the next step */}
          <Button key={step} type="submit" className="flex-1" disabled={isSubmitting}>
            {step < STEPS.length - 1 ? t('Continue') : isSubmitting ? t('Setting up...') : t('Complete Setup')}
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
