import { t } from '@pagepress/plugin-sdk/admin';
// The settings of the shop, and the keys of Stripe

import { useEffect, useState, type ReactNode } from 'react';
import { Button, Input, ListSkeleton, PageHeader, toast } from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import { amountText, decimalsOf, parseAmount } from './money.js';
import { SIZE_UNITS, WEIGHT_UNITS, type ShopSettings } from './settings.js';

type Api = AdminPluginContext['api'];
const failed = (error: Error) => toast.error(error.message);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-sm"><span className="font-medium">{label}</span>{children}</label>
);
const Select = ({ value, onChange, options, label }: { value: string; onChange: (value: string) => void; options: readonly string[]; label: string }) => (
  <Field label={label}>
    <select className="h-9 rounded-md border bg-background px-2 text-sm" value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
  </Field>
);
const Check = ({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
);

interface Keys { hasSecretKey: boolean; hasWebhookSecret: boolean }

function StripeKeys({ api }: { api: Api }) {
  const [stored, setStored] = useState<Keys | null>(null);
  const [keys, setKeys] = useState({ secretKey: '', webhookSecret: '' });
  useEffect(() => { api.get<Keys>('/payment-keys').then(setStored, failed); }, [api]);
  const save = (body: object) => api.put<Keys>('/payment-keys', body)
    .then((next) => { setStored(next); setKeys({ secretKey: '', webhookSecret: '' }); toast.success(t('Saved')); }, failed);
  const field = (name: keyof typeof keys, label: string, has: boolean | undefined) => (
    <Field label={label}>
      <Input type="password" autoComplete="new-password" placeholder={has ? t('Stored. Leave empty to keep it') : ''} value={keys[name]}
        onChange={(event) => setKeys({ ...keys, [name]: event.target.value })} />
    </Field>
  );
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save(keys); }}>
      <h2 className="font-medium">{t('Stripe')}</h2>
      <p className="text-sm text-muted-foreground">
        {t('In Stripe, add a webhook to {{origin}}/pp-admin/api/x/shop/webhooks/stripe with the events checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired and charge.refunded.', { origin: window.location.origin })}
      </p>
      {field('secretKey', 'Secret key', stored?.hasSecretKey)}
      {field('webhookSecret', 'Signing secret of the webhook', stored?.hasWebhookSecret)}
      <div className="flex gap-2">
        <Button type="submit" disabled={!keys.secretKey && !keys.webhookSecret}>{t('Save keys')}</Button>
        {stored?.hasSecretKey && <Button type="button" variant="outline" onClick={() => void save({ secretKey: null, webhookSecret: null })}>{t('Remove keys')}</Button>}
      </div>
    </form>
  );
}

export function SettingsPage({ api }: { api: Api }) {
  const [values, setValues] = useState<ShopSettings | null>(null);
  const [amounts, setAmounts] = useState({ flatRate: '', freeShippingFrom: '' });
  const show = (next: ShopSettings) => {
    const decimals = decimalsOf(next.currency);
    setValues(next);
    setAmounts({ flatRate: amountText(next.flatRate, decimals), freeShippingFrom: amountText(next.freeShippingFrom, decimals) });
  };
  useEffect(() => { api.get<ShopSettings>('/settings').then(show, failed); }, [api]);
  if (!values) return <ListSkeleton />;
  const set = <K extends keyof ShopSettings>(key: K, value: ShopSettings[K]) => setValues({ ...values, [key]: value });
  const input = (key: 'taxHomeCountry' | 'sellerName' | 'sellerStreet' | 'sellerZip' | 'sellerCity' | 'sellerEmail' | 'sellerPhone' | 'sellerVatId'
    | 'sellerTaxNumber' | 'invoicePrefix' | 'smallBusinessNote' | 'reverseChargeNote' | 'exportNote' | 'invoiceFooter' | 'withdrawalFormPath' | 'digitalConsent' | 'buttonText' | 'legalNotice' | 'cartPath' | 'checkoutPath' | 'termsPath' | 'withdrawalPath' | 'privacyPath' | 'bankHolder' | 'bankIban' | 'bankBic', label: string) => (
    <Field label={label}><Input value={values[key]} onChange={(e) => set(key, e.target.value)} /></Field>
  );

  const save = () => {
    const decimals = decimalsOf(values.currency);
    const flatRate = parseAmount(amounts.flatRate || '0', decimals);
    const freeShippingFrom = parseAmount(amounts.freeShippingFrom || '0', decimals);
    if (flatRate === null || freeShippingFrom === null) return void toast.error(t('Enter amounts such as 4.90'));
    api.put<ShopSettings>('/settings', { ...values, flatRate, freeShippingFrom }).then((saved) => { show(saved); toast.success(t('Saved')); }, failed);
  };

  return (
    <div className="max-w-md space-y-10">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <PageHeader title={t('Shop settings')} />
        <Field label={t('Currency (three letters; changing it does not convert prices)')}>
          <Input value={values.currency} maxLength={3} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
        </Field>
        <Field label={t('Way of writing prices, such as en or de-DE')}><Input value={values.locale} onChange={(e) => set('locale', e.target.value)} /></Field>
        <Check label={t('Prices include tax')} checked={values.pricesIncludeTax} onChange={(value) => set('pricesIncludeTax', value)} />
        {!values.pricesIncludeTax && <p className="text-sm text-muted-foreground">{t('Ordering needs a tax rate for your country, under Tax, shipping and coupons.')}</p>}
        <Select label={t('Weight unit')} value={values.weightUnit} options={Object.keys(WEIGHT_UNITS)} onChange={(value) => set('weightUnit', value as ShopSettings['weightUnit'])} />
        <Select label={t('Size unit')} value={values.sizeUnit} options={Object.keys(SIZE_UNITS)} onChange={(value) => set('sizeUnit', value as ShopSettings['sizeUnit'])} />

        <h2 className="font-medium">{t('Checkout')}</h2>
        <Select label={t('Language of checkout and emails')} value={values.language} options={['en', 'de']} onChange={(value) => set('language', value as ShopSettings['language'])} />
        {input('buttonText', 'Text of the order button (empty: the one of the language)')}
        {input('legalNotice', 'Information above the order button (empty: the one of the language)')}
        {input('cartPath', 'Address of the cart page')}
        {input('checkoutPath', 'Address of the checkout page')}
        {input('termsPath', 'Address of your terms')}
        {input('withdrawalPath', 'Address of your right of withdrawal')}
        {input('privacyPath', 'Address of your privacy policy')}

        <h2 className="font-medium">{t('Tax')}</h2>
        <p className="text-sm text-muted-foreground">{t('Have these settings, the rates and the invoices checked by a tax advisor.')}</p>
        {input('taxHomeCountry', 'Your country (two letters)')}
        <Check label={t('Small business: no tax is charged')} checked={values.smallBusiness} onChange={(value) => set('smallBusiness', value)} />
        <Check label={t('Tax of the country of delivery in the EU (OSS)')} checked={values.oss} onChange={(value) => set('oss', value)} />
        <Check label={t('Deliveries outside the EU are free of tax')} checked={values.exportTaxFree} onChange={(value) => set('exportTaxFree', value)} />
        <Select label={t('Round the tax per line or per total')} value={values.taxRounding} options={['line', 'total']} onChange={(value) => set('taxRounding', value as ShopSettings['taxRounding'])} />

        <h2 className="font-medium">{t('Invoices (need name, address, and VAT ID or tax number)')}</h2>
        {input('sellerName', 'Name of your business')}
        {input('sellerStreet', 'Street and number')}
        {input('sellerZip', 'Postcode')}
        {input('sellerCity', 'City')}
        {input('sellerEmail', 'Email (needed for electronic invoices)')}
        {input('sellerPhone', 'Phone (needed for electronic invoices)')}
        {input('sellerVatId', 'VAT ID')}
        {input('sellerTaxNumber', 'Tax number')}
        {input('invoicePrefix', 'Text before the invoice number')}
        {input('invoiceFooter', 'Text below every invoice')}
        {input('smallBusinessNote', 'Note of a small business (empty: the one of the language)')}
        {input('reverseChargeNote', 'Note for reverse charge (empty: the one of the language)')}
        {input('exportNote', 'Note for exports (empty: the one of the language)')}

        <h2 className="font-medium">{t('Withdrawal and downloads')}</h2>
        {input('withdrawalFormPath', 'Address of the page to withdraw')}
        {input('digitalConsent', 'Consent for digital content (empty: the one of the language)')}
        <Field label={t('Days a download link works')}><Input type="number" min={1} max={365} value={values.downloadDays} onChange={(e) => set('downloadDays', Number(e.target.value))} /></Field>
        <Field label={t('Downloads per link')}><Input type="number" min={1} max={100} value={values.downloadLimit} onChange={(e) => set('downloadLimit', Number(e.target.value))} /></Field>

        <h2 className="font-medium">{t('Shipping')}</h2>
        <Check label={t('Flat rate')} checked={values.flatRateEnabled} onChange={(value) => set('flatRateEnabled', value)} />
        <Field label={t('Flat rate amount')}><Input value={amounts.flatRate} inputMode="decimal" onChange={(e) => setAmounts({ ...amounts, flatRate: e.target.value })} /></Field>
        <Field label={t('Free shipping from (0: never)')}><Input value={amounts.freeShippingFrom} inputMode="decimal" onChange={(e) => setAmounts({ ...amounts, freeShippingFrom: e.target.value })} /></Field>
        <Check label={t('Pick up')} checked={values.pickupEnabled} onChange={(value) => set('pickupEnabled', value)} />

        <h2 className="font-medium">{t('Bank transfer (offered when there is an IBAN)')}</h2>
        {input('bankHolder', 'Account holder')}
        {input('bankIban', 'IBAN')}
        {input('bankBic', 'BIC')}
        <Button type="submit">{t('Save')}</Button>
      </form>
      <StripeKeys api={api} />
    </div>
  );
}
