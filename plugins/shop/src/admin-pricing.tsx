import { t } from '@pagepress/plugin-sdk/admin';
// Tax rates, shipping zones and coupons

import { useEffect, useState, type ReactNode } from 'react';
import { Button, Input, ListSkeleton, PageHeader, toast } from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import { amountText, decimalsOf, parseAmount } from './money.js';
import type { ShopSettings } from './settings.js';
import { BASES, type Zone } from './shipping.js';
import type { CouponRow } from './tables.js';
import type { TaxRate } from './tax.js';

type Api = AdminPluginContext['api'];
const failed = (error: Error) => toast.error(error.message);
const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-sm"><span className="font-medium">{label}</span>{children}</label>
);
const Choice = ({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (value: string) => void }) => (
  <select aria-label={label} className="h-9 rounded-md border bg-background px-2 text-sm" value={value} onChange={(event) => onChange(event.target.value)}>
    {options.map((option) => <option key={option} value={option}>{option}</option>)}
  </select>
);
const list = (text: string) => text.split(',').map((one) => one.trim()).filter(Boolean);

/** `19` or `7,7` as basis points */
function percent(text: string): number {
  const value = Math.round(Number(text.replace(',', '.')) * 100);
  if (!text.trim() || !Number.isFinite(value) || value < 0 || value > 10_000) throw new Error(`"${text}" is not a rate`);
  return value;
}

// ─── Tax rates ─────────────────────────────────────────────────────────

function Rates({ api }: { api: Api }) {
  const [rows, setRows] = useState<Array<{ country: string; taxClass: string; rate: string; validFrom: string }> | null>(null);
  const show = (rates: TaxRate[]) => setRows(rates.map((one) => ({ ...one, rate: String(one.rate / 100) })));
  useEffect(() => { api.get<TaxRate[]>('/tax-rates').then(show, failed); }, [api]);
  if (!rows) return <ListSkeleton rows={2} />;
  const set = (index: number, change: Partial<(typeof rows)[number]>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const save = () => {
    try {
      const rates = rows.map((row) => ({ ...row, country: row.country.trim().toUpperCase(), rate: percent(row.rate) }));
      api.put<TaxRate[]>('/tax-rates', { rates }).then((saved) => { show(saved); toast.success(t('Rates saved')); }, failed);
    } catch (error) {
      failed(error as Error);
    }
  };
  return (
    <section aria-label={t('Tax rates')} className="space-y-3">
      <h2 className="font-medium">{t('Tax rates')}</h2>
      <p className="text-sm text-muted-foreground">
        {t('A new rate gets its own line with the day it starts. Orders keep the rate of their day. Without a rate for your country no tax is shown and no invoice is made.')}
      </p>
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap gap-2">
          <Input className="w-20" aria-label={t('Country {{value}}', { value: index + 1 })} placeholder={t('DE')} maxLength={2} value={row.country} onChange={(e) => set(index, { country: e.target.value })} />
          <Choice label={t('Class {{value}}', { value: index + 1 })} value={row.taxClass} options={['standard', 'reduced']} onChange={(taxClass) => set(index, { taxClass })} />
          <Input className="w-24" aria-label={t('Rate {{value}}', { value: index + 1 })} placeholder="%" inputMode="decimal" value={row.rate} onChange={(e) => set(index, { rate: e.target.value })} />
          <Input className="w-40" type="date" aria-label={t('Valid from {{value}}', { value: index + 1 })} value={row.validFrom} onChange={(e) => set(index, { validFrom: e.target.value })} />
          <Button type="button" variant="ghost" onClick={() => setRows(rows.filter((_row, i) => i !== index))}>{t('Remove')}</Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => setRows([...rows, { country: '', taxClass: 'standard', rate: '', validFrom: new Date().toISOString().slice(0, 10) }])}>{t('Add rate')}</Button>
        <Button type="button" onClick={save}>{t('Save rates')}</Button>
      </div>
    </section>
  );
}

// ─── Shipping zones ────────────────────────────────────────────────────

interface MethodRow { id: string; name: string; basis: string; tiers: string; surcharges: string; freeFrom: string }
interface ZoneRow { name: string; countries: string; postcodes: string; methods: MethodRow[] }

function Zones({ api, currency }: { api: Api; currency: string }) {
  const decimals = decimalsOf(currency);
  const [zones, setZones] = useState<ZoneRow[] | null>(null);
  const money = (amount: number) => amountText(amount, decimals);
  /** Weight and number of items are whole numbers, subtotals are money */
  const from = (basis: string, value: number) => (basis === 'amount' ? money(value) : String(value));
  const show = (saved: Zone[]) => setZones(saved.map((zone) => ({
    name: zone.name, countries: zone.countries.join(', '), postcodes: zone.postcodes.join(', '),
    methods: zone.methods.map((method) => ({
      id: method.id, name: method.name, basis: method.basis,
      tiers: method.tiers.map((tier) => `${from(method.basis, tier.from)}: ${money(tier.price)}`).join('; '),
      surcharges: Object.entries(method.classSurcharges).map(([name, value]) => `${name}: ${money(value)}`).join('; '),
      freeFrom: method.freeFrom ? money(method.freeFrom) : '',
    })),
  })));
  useEffect(() => { api.get<Zone[]>('/shipping-zones').then(show, failed); }, [api]);
  if (!zones) return <ListSkeleton rows={2} />;

  const amount = (text: string) => {
    const value = parseAmount(text.trim(), decimals);
    if (value === null) throw new Error(`"${text}" is not an amount`);
    return value;
  };
  const pairs = (text: string) => text.split(';').map((one) => one.trim()).filter(Boolean).map((one) => {
    const [key, value] = one.split(':');
    if (value === undefined) throw new Error(`Write "${one}" as "from: price"`);
    return [key!.trim(), value] as const;
  });
  const save = () => {
    try {
      const body = zones.map((zone) => ({
        name: zone.name, countries: list(zone.countries).map((one) => one.toUpperCase()), postcodes: list(zone.postcodes),
        methods: zone.methods.map((method) => ({
          id: method.id, name: method.name, basis: method.basis,
          tiers: pairs(method.tiers).map(([key, price]) => ({ from: method.basis === 'amount' ? amount(key) : Math.round(Number(key)), price: amount(price) })),
          classSurcharges: Object.fromEntries(pairs(method.surcharges).map(([name, value]) => [name, amount(value)])),
          freeFrom: method.freeFrom.trim() ? amount(method.freeFrom) : 0,
        })),
      }));
      api.put<Zone[]>('/shipping-zones', { zones: body }).then((saved) => { show(saved); toast.success(t('Zones saved')); }, failed);
    } catch (error) {
      failed(error as Error);
    }
  };
  const set = (index: number, change: Partial<ZoneRow>) => setZones(zones.map((zone, i) => (i === index ? { ...zone, ...change } : zone)));
  return (
    <section aria-label={t('Shipping zones')} className="space-y-3">
      <h2 className="font-medium">{t('Shipping zones')}</h2>
      <p className="text-sm text-muted-foreground">
        {t('The first zone that fits the address wins. With zones, the flat rate of the settings is not offered. Prices are written as “from: price; from: price”, from a weight in grams, a number of items or a subtotal.')}
      </p>
      {zones.map((zone, index) => {
        const setMethod = (at: number, change: Partial<MethodRow>) => set(index, { methods: zone.methods.map((one, i) => (i === at ? { ...one, ...change } : one)) });
        return (
          <fieldset key={index} className="space-y-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">{t('Zone {{value}}', { value: index + 1 })}</legend>
            <Field label={t('Name')}><Input value={zone.name} onChange={(e) => set(index, { name: e.target.value })} /></Field>
            <Field label={t('Countries (codes separated by commas, * for all)')}><Input value={zone.countries} onChange={(e) => set(index, { countries: e.target.value })} /></Field>
            <Field label={t('Postcodes (empty: all; 12* or 1000-1999)')}><Input value={zone.postcodes} onChange={(e) => set(index, { postcodes: e.target.value })} /></Field>
            {zone.methods.map((method, at) => (
              <div key={at} className="flex flex-wrap items-end gap-2">
                <Field label={t('Method')}><Input value={method.name} onChange={(e) => setMethod(at, { name: e.target.value })} /></Field>
                <Field label={t('Prices by')}><Choice label={t('Prices by')} value={method.basis} options={BASES} onChange={(basis) => setMethod(at, { basis })} /></Field>
                <Field label={t('From: price')}><Input value={method.tiers} onChange={(e) => setMethod(at, { tiers: e.target.value })} /></Field>
                <Field label={t('Surcharges (class: price)')}><Input value={method.surcharges} onChange={(e) => setMethod(at, { surcharges: e.target.value })} /></Field>
                <Field label={t('Free from')}><Input className="w-28" value={method.freeFrom} onChange={(e) => setMethod(at, { freeFrom: e.target.value })} /></Field>
                <Button type="button" variant="ghost" onClick={() => set(index, { methods: zone.methods.filter((_one, i) => i !== at) })}>{t('Remove method')}</Button>
              </div>
            ))}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => set(index, {
                methods: [...zone.methods, { id: Math.random().toString(36).slice(2, 10), name: 'Shipping', basis: 'flat', tiers: `0: ${money(0)}`, surcharges: '', freeFrom: '' }],
              })}>{t('Add method')}</Button>
              <Button type="button" variant="ghost" onClick={() => setZones(zones.filter((_zone, i) => i !== index))}>{t('Remove zone')}</Button>
            </div>
          </fieldset>
        );
      })}
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => setZones([...zones, { name: '', countries: '*', postcodes: '', methods: [] }])}>{t('Add zone')}</Button>
        <Button type="button" onClick={save}>{t('Save zones')}</Button>
      </div>
    </section>
  );
}

// ─── Coupons ───────────────────────────────────────────────────────────

type Coupon = CouponRow & { used: number };
const blank = { id: '', code: '', type: 'percent', value: '', startsAt: '', endsAt: '', minAmount: '', productIds: '', maxUses: '', maxPerCustomer: '', active: true };

function Coupons({ api, currency }: { api: Api; currency: string }) {
  const decimals = decimalsOf(currency);
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [form, setForm] = useState(blank);
  useEffect(() => { api.get<Coupon[]>('/coupons').then(setCoupons, failed); }, [api]);
  if (!coupons) return <ListSkeleton rows={2} />;
  const valueText = (one: Coupon) => (one.type === 'percent' ? `${one.value / 100} %` : one.type === 'fixed' ? `${amountText(one.value, decimals)} ${currency}` : 'Free shipping');
  const edit = (one: Coupon) => setForm({
    id: one.id, code: one.code, type: one.type, value: one.type === 'percent' ? String(one.value / 100) : one.type === 'fixed' ? amountText(one.value, decimals) : '',
    startsAt: one.startsAt, endsAt: one.endsAt, minAmount: one.minAmount ? amountText(one.minAmount, decimals) : '', productIds: one.productIds.join(', '),
    maxUses: String(one.maxUses || ''), maxPerCustomer: String(one.maxPerCustomer || ''), active: one.active,
  });
  const set = (change: Partial<typeof blank>) => setForm({ ...form, ...change });
  const save = () => {
    try {
      const amount = (text: string) => {
        const value = parseAmount(text.trim() || '0', decimals);
        if (value === null) throw new Error(`"${text}" is not an amount`);
        return value;
      };
      const { id, productIds, ...rest } = form;
      api.put<Coupon[]>('/coupons', {
        ...rest, ...(id && { id }),
        value: form.type === 'percent' ? percent(form.value) : form.type === 'fixed' ? amount(form.value) : 0,
        minAmount: amount(form.minAmount), productIds: list(productIds), maxUses: Number(form.maxUses) || 0, maxPerCustomer: Number(form.maxPerCustomer) || 0,
      }).then((saved) => { setCoupons(saved); setForm(blank); toast.success(t('Coupon saved')); }, failed);
    } catch (error) {
      failed(error as Error);
    }
  };
  return (
    <section aria-label={t('Coupons')} className="space-y-3">
      <h2 className="font-medium">{t('Coupons')}</h2>
      <ul className="text-sm">
        {coupons.map((one) => (
          <li key={one.id} className="flex items-center gap-3 border-b py-1">
            <strong>{one.code}</strong><span>{valueText(one)}</span>
            <span>{`used ${one.used}${one.maxUses ? ` of ${one.maxUses}` : ''}`}</span>{!one.active && <span>{t('off')}</span>}
            <Button type="button" variant="ghost" onClick={() => edit(one)}>{t('Change {{code}}', { code: one.code })}</Button>
          </li>
        ))}
      </ul>
      <form className="grid max-w-2xl gap-2 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); save(); }}>
        <Field label={t('Code')}><Input value={form.code} onChange={(e) => set({ code: e.target.value })} /></Field>
        <Field label={t('Kind')}><Choice label={t('Kind')} value={form.type} options={['percent', 'fixed', 'shipping']} onChange={(type) => set({ type })} /></Field>
        <Field label={t('Percent or amount')}><Input inputMode="decimal" disabled={form.type === 'shipping'} value={form.value} onChange={(e) => set({ value: e.target.value })} /></Field>
        <Field label={t('From a subtotal of')}><Input inputMode="decimal" value={form.minAmount} onChange={(e) => set({ minAmount: e.target.value })} /></Field>
        <Field label={t('First day')}><Input type="date" value={form.startsAt} onChange={(e) => set({ startsAt: e.target.value })} /></Field>
        <Field label={t('Last day')}><Input type="date" value={form.endsAt} onChange={(e) => set({ endsAt: e.target.value })} /></Field>
        <Field label={t('Uses in total (empty: no limit)')}><Input inputMode="numeric" value={form.maxUses} onChange={(e) => set({ maxUses: e.target.value })} /></Field>
        <Field label={t('Uses per customer')}><Input inputMode="numeric" value={form.maxPerCustomer} onChange={(e) => set({ maxPerCustomer: e.target.value })} /></Field>
        <Field label={t('Only these products (IDs, separated by commas)')}><Input value={form.productIds} onChange={(e) => set({ productIds: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />{' '}{t('Active')}</label>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit">{t('Save coupon')}</Button>
          {form.id && <Button type="button" variant="outline" onClick={() => setForm(blank)}>{t('New coupon')}</Button>}
        </div>
      </form>
    </section>
  );
}

export function PricingPage({ api }: { api: Api }) {
  const [currency, setCurrency] = useState('');
  useEffect(() => { api.get<ShopSettings>('/settings').then((found) => setCurrency(found.currency), failed); }, [api]);
  return (
    <div className="space-y-10">
      <PageHeader title={t('Tax, shipping and coupons')} />
      <Rates api={api} />
      {currency && <><Zones api={api} currency={currency} /><Coupons api={api} currency={currency} /></>}
    </div>
  );
}
