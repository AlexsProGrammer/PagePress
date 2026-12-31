import { addTranslations, t } from '@pagepress/plugin-sdk/admin';
import german from './admin-de.json' with { type: 'json' };
// The admin part: the blocks in the builder, the variants below a product, the product table,
// import and export, and the settings

import { createElement, useCallback, useEffect, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { Button, Input, ListSkeleton, MediaField, PageHeader, Pagination, defineAdminPlugin, toast } from '@pagepress/plugin-sdk/admin';
import type { AdminPluginContext } from '@pagepress/plugin-sdk/admin';
import type { ProductResponse, ProductRows } from './api.js';
import { OrdersPage } from './admin-orders.js';
import { SettingsPage } from './admin-settings.js';
import { shopBlocks } from './blocks.js';
import type { ImportReport } from './csv.js';
import { amountText, decimalsOf, parseAmount } from './money.js';
import { choiceKey, choiceLabel, combinations } from './options.js';
import { fromBase, SIZE_UNITS, toBase, WEIGHT_UNITS } from './settings.js';
import { DELIVERIES_LIST as DELIVERIES } from './states.js';
import type { Delivery, Variant } from './store.js';
import { PricingPage } from './admin-pricing.js';
import { ReportsPage } from './admin-reports.js';

type Api = AdminPluginContext['api'];
const failed = (error: Error) => toast.error(error.message);

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-sm"><span className="font-medium">{label}</span>{children}</label>
);
const Choice = ({ value, onChange, options, label }: { value: string; onChange: (value: string) => void; options: readonly string[]; label: string }) => (
  <select aria-label={label} className="h-9 rounded-md border bg-background px-2 text-sm" value={value} onChange={(event) => onChange(event.target.value)}>
    {options.map((option) => <option key={option} value={option}>{option}</option>)}
  </select>
);

// ─── The variants below a product ──────────────────────────────────────

/** A variant with its numbers as typed */
interface Row {
  id?: string;
  options: Record<string, string>;
  sku: string;
  price: string;
  comparePrice: string;
  taxClass: string;
  shippingClass?: string;
  delivery?: Delivery;
  weight: string;
  trackStock: boolean;
  image: string;
  active: boolean;
  stock: number;
}

/** The file a buyer downloads. At most 7 MB */
function DigitalFile({ api, variantId, label }: { api: Api; variantId: string; label: string }) {
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  useEffect(() => { api.get<{ file: { name: string; size: number } | null }>(`/variants/${variantId}/file`).then((found) => setFile(found.file), failed); }, [api, variantId]);
  const upload = (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > 7 * 1024 * 1024) return void toast.error(t('The file can be at most 7 MB'));
    const reader = new FileReader();
    reader.onload = () => {
      api.put<{ file: { name: string; size: number } }>(`/variants/${variantId}/file`, { name: chosen.name, type: chosen.type, data: String(reader.result).split(',')[1] ?? '' })
        .then((saved) => { setFile(saved.file); toast.success(t('File saved')); }, failed);
    };
    reader.readAsDataURL(chosen);
  };
  return (
    <div className="space-y-1 text-sm">
      <p>{file ? t('File: {{name}} ({{value}} KB)', { name: file.name, value: Math.ceil(file.size / 1024) }) : t('No file yet: this cannot be bought')}</p>
      <input type="file" aria-label={t('File of {{label}}', { label: label })} onChange={(event) => upload(event.target.files?.[0])} />
    </div>
  );
}

function ProductPanel({ api, entryId }: { api: Api; entryId: string }) {
  const [product, setProduct] = useState<ProductResponse | null>(null);
  const [options, setOptions] = useState<Array<{ name: string; values: string }>>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [size, setSize] = useState({ length: '', width: '', height: '' });
  const [newStock, setNewStock] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const show = useCallback((data: ProductResponse) => {
    const { settings } = data;
    const decimals = decimalsOf(settings.currency);
    const unit = (value: number | null, factor: number) => (value === null ? '' : String(fromBase(value, factor)));
    setProduct(data);
    setOptions(data.options.map((option) => ({ name: option.name, values: option.values.join(', ') })));
    setRows(data.variants.map((variant: Variant) => ({
      ...variant,
      sku: variant.sku ?? '',
      price: amountText(variant.price, decimals),
      comparePrice: variant.comparePrice === null ? '' : amountText(variant.comparePrice, decimals),
      weight: unit(variant.weight, WEIGHT_UNITS[settings.weightUnit]),
    })));
    const factor = SIZE_UNITS[settings.sizeUnit];
    setSize({ length: unit(data.length, factor), width: unit(data.width, factor), height: unit(data.height, factor) });
    setNewStock({});
  }, []);

  useEffect(() => { api.get<ProductResponse>(`/products/${entryId}`).then(show, failed); }, [api, entryId, show]);
  if (!product) return <ListSkeleton rows={3} />;
  const { settings } = product;
  const decimals = decimalsOf(settings.currency);

  const parsedOptions = () => options
    .map((option) => ({ name: option.name.trim(), values: [...new Set(option.values.split(',').map((v) => v.trim()).filter(Boolean))] }))
    .filter((option) => option.name && option.values.length);

  const create = () => {
    try {
      const known = new Map(rows.map((row) => [choiceKey(row.options), row]));
      const first = rows[0]!;
      setRows(combinations(parsedOptions()).map((choice) => known.get(choiceKey(choice)) ?? {
        ...first, id: undefined, sku: '', options: choice, stock: 0,
      }));
    } catch (error) {
      failed(error as Error);
    }
  };

  const save = async () => {
    const amount = (text: string, what: string) => {
      const value = parseAmount(text, decimals);
      if (value === null) throw new Error(`"${text}" is not a ${what}`);
      return value;
    };
    const measure = (text: string, factor: number) => {
      if (!text.trim()) return null;
      const value = Number(text.replace(',', '.'));
      if (!Number.isFinite(value) || value < 0) throw new Error(`"${text}" is not a number`);
      return toBase(value, factor);
    };
    setSaving(true);
    try {
      const factor = SIZE_UNITS[settings.sizeUnit];
      show(await api.put<ProductResponse>(`/products/${entryId}`, {
        options: parsedOptions(),
        length: measure(size.length, factor), width: measure(size.width, factor), height: measure(size.height, factor),
        variants: rows.map(({ stock: _stock, id, ...row }) => ({
          ...(id && { id }),
          options: row.options,
          sku: row.sku.trim() || null,
          price: amount(row.price || '0', 'price'),
          comparePrice: row.comparePrice.trim() ? amount(row.comparePrice, 'price') : null,
          taxClass: row.taxClass.trim() || 'standard',
          shippingClass: row.shippingClass?.trim() ?? '',
          delivery: row.delivery ?? 'shipping',
          weight: measure(row.weight, WEIGHT_UNITS[settings.weightUnit]),
          trackStock: row.trackStock,
          image: row.image.trim(),
          active: row.active,
        })),
      }));
      toast.success(t('Variants saved'));
    } catch (error) {
      failed(error as Error);
    } finally {
      setSaving(false);
    }
  };

  const changeStock = async (row: Row) => {
    const quantity = Number(newStock[row.id!]);
    if (!Number.isInteger(quantity)) return toast.error(t('Stock is a whole number'));
    try {
      const { stock } = await api.post<{ stock: number }>(`/variants/${row.id}/stock`, { mode: 'set', quantity, reason: 'Changed on the product' });
      setRows((current) => current.map((one) => (one.id === row.id ? { ...one, stock } : one)));
      setNewStock((current) => ({ ...current, [row.id!]: '' }));
      toast.success(t('Stock changed'));
    } catch (error) {
      failed(error as Error);
    }
  };

  const set = (index: number, change: Partial<Row>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('Options, such as size or colour')}</legend>
        {options.map((option, index) => (
          <div key={index} className="flex flex-wrap gap-2">
            <Input aria-label={t('Option {{value}} name', { value: index + 1 })} placeholder={t('Name')} value={option.name}
              onChange={(e) => setOptions(options.map((o, i) => (i === index ? { ...o, name: e.target.value } : o)))} />
            <Input aria-label={t('Option {{value}} values', { value: index + 1 })} placeholder={t('Values, separated by commas')} value={option.values}
              onChange={(e) => setOptions(options.map((o, i) => (i === index ? { ...o, values: e.target.value } : o)))} />
            <Button type="button" variant="ghost" onClick={() => setOptions(options.filter((_o, i) => i !== index))}>{t('Remove option')}</Button>
          </div>
        ))}
        <div className="flex gap-2">
          {options.length < 3 && <Button type="button" variant="outline" onClick={() => setOptions([...options, { name: '', values: '' }])}>{t('Add option')}</Button>}
          <Button type="button" variant="outline" onClick={create}>{t('Create variants')}</Button>
        </div>
      </fieldset>

      {rows.map((row, index) => {
        const label = choiceLabel(row.options) || 'Standard';
        return (
          <fieldset key={row.id ?? choiceKey(row.options)} className="space-y-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">{label}</legend>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
              <Field label={t('SKU')}><Input value={row.sku} onChange={(e) => set(index, { sku: e.target.value })} /></Field>
              <Field label={t('Price ({{currency}})', { currency: settings.currency })}><Input inputMode="decimal" value={row.price} onChange={(e) => set(index, { price: e.target.value })} /></Field>
              <Field label={t('Former price')}><Input inputMode="decimal" value={row.comparePrice} onChange={(e) => set(index, { comparePrice: e.target.value })} /></Field>
              <Field label={t('Tax class (standard, reduced, none)')}><Input value={row.taxClass} onChange={(e) => set(index, { taxClass: e.target.value })} /></Field>
              <Field label={t('Shipping class')}><Input value={row.shippingClass ?? ''} onChange={(e) => set(index, { shippingClass: e.target.value })} /></Field>
              <Field label={t('Delivery')}>
                <Choice label={t('Delivery of {{label}}', { label: label })} value={row.delivery ?? 'shipping'} options={DELIVERIES} onChange={(value) => set(index, { delivery: value as Delivery })} />
              </Field>
              <Field label={t('Weight ({{weightUnit}})', { weightUnit: settings.weightUnit })}><Input inputMode="decimal" value={row.weight} onChange={(e) => set(index, { weight: e.target.value })} /></Field>
              <div className="space-y-1 text-sm sm:col-span-2"><span className="font-medium">{t('Picture')}</span>
                <MediaField label={t('Picture of {{label}}', { label: label })} value={row.image} onChange={(image) => set(index, { image })} />
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.trackStock} onChange={(e) => set(index, { trackStock: e.target.checked })} />{' '}{t('Track stock')}</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.active} onChange={(e) => set(index, { active: e.target.checked })} />{' '}{t('Shown in the shop')}</label>
            </div>
            {row.delivery === 'digital' && (row.id
              ? <DigitalFile api={api} variantId={row.id} label={label} />
              : <p className="text-sm">{t('Save first, then add the file.')}</p>)}
            {row.trackStock && row.id && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>{t('Stock:')}{' '}<strong>{row.stock}</strong></span>
                <Input className="w-28" inputMode="numeric" aria-label={t('New stock of {{label}}', { label: label })} placeholder={t('New stock')} value={newStock[row.id] ?? ''}
                  onChange={(e) => setNewStock({ ...newStock, [row.id!]: e.target.value })} />
                <Button type="button" variant="outline" disabled={!newStock[row.id]?.trim()} onClick={() => void changeStock(row)}>{t('Set stock')}</Button>
              </div>
            )}
          </fieldset>
        );
      })}

      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="text-sm font-medium">{t('Size for shipping')}</legend>
        {(['length', 'width', 'height'] as const).map((key) => (
          <Field key={key} label={`${key[0]!.toUpperCase()}${key.slice(1)} (${settings.sizeUnit})`}>
            <Input inputMode="decimal" value={size[key]} onChange={(e) => setSize({ ...size, [key]: e.target.value })} />
          </Field>
        ))}
      </fieldset>
      <Button type="button" loading={saving} onClick={() => void save()}>{t('Save variants')}</Button>
    </div>
  );
}

// ─── The product table ─────────────────────────────────────────────────

function ProductsPage({ api }: { api: Api }) {
  const [data, setData] = useState<ProductRows | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [stocks, setStocks] = useState<Record<string, string>>({});
  const [states, setStates] = useState<Record<string, boolean>>({});

  const reload = useCallback(() => api.get<ProductRows>(`/products?${new URLSearchParams({ page: String(page), ...(search && { search }) })}`)
    .then(setData, failed), [api, page, search]);
  useEffect(() => { void reload(); }, [reload]);

  const dirty = [prices, stocks, states].some((changes) => Object.keys(changes).length > 0);
  const save = async () => {
    const decimals = decimalsOf(data!.settings.currency);
    const variants = new Map<string, { id: string; price?: number; stock?: number }>();
    for (const [id, text] of Object.entries(prices)) {
      const price = parseAmount(text, decimals);
      if (price === null) return toast.error(t('"{{text}}" is not a price', { text: text }));
      variants.set(id, { id, price });
    }
    for (const [id, text] of Object.entries(stocks)) {
      if (!/^-?\d+$/.test(text.trim())) return toast.error(t('"{{text}}" is not a whole number', { text: text }));
      variants.set(id, { ...variants.get(id), id, stock: Number(text) });
    }
    try {
      await api.put('/products', {
        variants: [...variants.values()],
        products: Object.entries(states).map(([id, published]) => ({ id, published })),
      });
      await reload();
      setPrices({});
      setStocks({});
      setStates({});
      toast.success(t('Saved'));
    } catch (error) {
      failed(error as Error);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Product table')} description={t('Change prices, stock and status of many products at once')} />
      <Input aria-label={t('Search products')} placeholder={t('Search by name')} value={search}
        onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      {!data ? <ListSkeleton /> : data.products.length === 0 ? <p>{t('No products yet. Add them under Products or import a file.')}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left">{['Product', 'Variant', 'SKU', `Price (${data.settings.currency})`, 'Stock', 'Published'].map((title) => <th key={title} className="p-2">{title}</th>)}</tr></thead>
            <tbody>
              {data.products.flatMap((product) => product.variants.map((variant, index) => {
                const label = `${product.title}${choiceLabel(variant.options) ? `, ${choiceLabel(variant.options)}` : ''}`;
                return (
                  <tr key={variant.id} className="border-t">
                    <td className="p-2">{index === 0 ? <a className="underline" href={`/pp-admin/content/product/${product.id}`}>{product.title}</a> : null}</td>
                    <td className="p-2">{choiceLabel(variant.options) || t('Standard')}</td>
                    <td className="p-2">{variant.sku}</td>
                    <td className="p-2"><Input className="w-28" aria-label={t('Price of {{label}}', { label: label })} inputMode="decimal"
                      value={prices[variant.id] ?? amountText(variant.price, decimalsOf(data.settings.currency))}
                      onChange={(e) => setPrices({ ...prices, [variant.id]: e.target.value })} /></td>
                    <td className="p-2"><Input className="w-24" aria-label={t('Stock of {{label}}', { label: label })} inputMode="numeric"
                      placeholder={variant.trackStock ? '' : t('not tracked')}
                      value={stocks[variant.id] ?? (variant.trackStock ? String(variant.stock) : '')}
                      onChange={(e) => setStocks({ ...stocks, [variant.id]: e.target.value })} /></td>
                    <td className="p-2">{index === 0 ? <input type="checkbox" aria-label={`${product.title} published`}
                      checked={states[product.id] ?? product.published} onChange={(e) => setStates({ ...states, [product.id]: e.target.checked })} /> : null}</td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      )}
      <Button type="button" disabled={!dirty} onClick={() => void save()}>{t('Save changes')}</Button>
      {data && <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />}
    </div>
  );
}

// ─── Import and export ─────────────────────────────────────────────────

function ImportPage({ api }: { api: Api }) {
  const [text, setText] = useState('');
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (dryRun: boolean) => {
    setBusy(true);
    try {
      setReport(await api.post<ImportReport>('/import', { csv: text, dryRun }));
    } catch (error) {
      failed(error as Error);
    } finally {
      setBusy(false);
    }
  };
  const download = async () => {
    try {
      const { csv } = await api.get<{ csv: string }>('/export');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'products.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      failed(error as Error);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('Import and export')} description={t('CSV files of the shop, or a product export of WooCommerce')}>
        <Button type="button" variant="outline" onClick={() => void download()}>{t('Export products')}</Button>
      </PageHeader>
      <Field label={t('CSV file')}>
        <input type="file" accept=".csv,text/csv" onChange={(event) => {
          setReport(null);
          void event.target.files?.[0]?.text().then(setText);
        }} />
      </Field>
      <p className="text-sm text-muted-foreground">{t('First test the file. Nothing changes until you import it.')}</p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" loading={busy} disabled={!text} onClick={() => void run(true)}>{t('Test run')}</Button>
        <Button type="button" loading={busy} disabled={!text || !report?.dryRun} onClick={() => void run(false)}>{t('Import')}</Button>
      </div>
      {report && (
        <section aria-label={t('Report')} className="space-y-2 rounded-md border p-4 text-sm">
          <h2 className="font-medium">{report.dryRun ? t('Test run: nothing was changed') : t('Imported')}</h2>
          <p>{t('{{rows}} rows. Products: {{created}} new, {{updated}} changed, {{unchanged}} unchanged, {{failed}} with errors.', { rows: report.rows, created: report.created, updated: report.updated, unchanged: report.unchanged, failed: report.failed })}</p>
          {report.warnings.map((warning) => <p key={warning}>{warning}</p>)}
          <ul className="max-h-64 overflow-auto text-destructive">
            {report.errors.slice(0, 200).map((error, index) => <li key={index}>{t('Row {{row}}: {{message}}', { row: error.row, message: error.message })}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}

export default defineAdminPlugin({
  setup(pp) {
    addTranslations('de', german);
    for (const block of shopBlocks(createElement, z)) pp.blocks.register(block);
    pp.admin.addEntryPanel({
      id: 'variants', title: t('Variants, stock and shipping'), type: 'product', permission: 'shop.products.write',
      component: ({ entryId }) => <ProductPanel api={pp.api} entryId={entryId} />,
    });
    pp.admin.addPage({ path: 'orders', title: t('Orders'), permission: 'shop.orders.read', component: () => <OrdersPage api={pp.api} /> });
    pp.admin.addNavItem({ label: t('Orders'), icon: 'receipt', page: 'orders', permission: 'shop.orders.read' });
    pp.admin.addPage({ path: '', title: t('Product table'), permission: 'shop.products.write', component: () => <ProductsPage api={pp.api} /> });
    pp.admin.addPage({ path: 'import', title: t('Import and export'), permission: 'shop.products.write', component: () => <ImportPage api={pp.api} /> });
    pp.admin.addPage({ path: 'settings', title: t('Shop settings'), permission: 'shop.settings', component: () => <SettingsPage api={pp.api} /> });
    pp.admin.addPage({ path: 'pricing', title: t('Tax, shipping and coupons'), permission: 'shop.settings', component: () => <PricingPage api={pp.api} /> });
    pp.admin.addNavItem({ label: t('Tax and coupons'), icon: 'percent', page: 'pricing', permission: 'shop.settings' });
    pp.admin.addPage({ path: 'reports', title: t('Reports'), permission: 'shop.orders.read', component: () => <ReportsPage api={pp.api} /> });
    pp.admin.addNavItem({ label: t('Reports'), icon: 'chart-bar', page: 'reports', permission: 'shop.orders.read' });
    pp.admin.addNavItem({ label: t('Product table'), icon: 'table', page: '', permission: 'shop.products.write' });
    pp.admin.addNavItem({ label: t('Import products'), icon: 'upload', page: 'import', permission: 'shop.products.write' });
    pp.admin.addNavItem({ label: t('Shop settings'), icon: 'shopping-bag', page: 'settings', permission: 'shop.settings' });
  },
});
