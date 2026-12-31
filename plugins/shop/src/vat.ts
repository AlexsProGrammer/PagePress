// Checks a VAT ID with the service of the EU (VIES). Only a clear "valid" removes the tax

import { isEu } from './tax.js';

export interface VatCheck {
  id: string;
  valid: boolean;
  /** Whether the service answered at all */
  checked: boolean;
  checkedAt: string;
}

const CACHE_MS = 60 * 60 * 1000;
const CACHE_SIZE = 500;
const cache = new Map<string, VatCheck>();

export const cleanVatId = (value: string) => value.replace(/[\s.-]/g, '').toUpperCase();
/** Greece writes `EL` in its VAT IDs */
export const vatCountry = (id: string) => (id.startsWith('EL') ? 'GR' : id.slice(0, 2));
export const looksLikeVatId = (id: string) => /^[A-Z]{2}[A-Z0-9+*]{2,12}$/.test(id) && isEu(vatCountry(id));

/** Only tests may point somewhere else */
const apiBase = () => (process.env.NODE_ENV === 'test' && process.env.SHOP_VIES_API_BASE) || 'https://ec.europa.eu/taxation_customs/vies/rest-api';

export async function checkVatId(value: string): Promise<VatCheck> {
  const id = cleanVatId(value);
  const now = new Date();
  const nothing: VatCheck = { id, valid: false, checked: false, checkedAt: now.toISOString() };
  if (!looksLikeVatId(id)) return { ...nothing, checked: true };
  const known = cache.get(id);
  if (known && now.getTime() - Date.parse(known.checkedAt) < CACHE_MS) return known;
  try {
    const response = await fetch(`${apiBase()}/ms/${id.slice(0, 2)}/vat/${encodeURIComponent(id.slice(2))}`, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return nothing;
    const answer = await response.json() as { isValid?: unknown; userError?: unknown };
    // The register of a country that does not answer says neither yes nor no
    if (typeof answer.isValid !== 'boolean' || (typeof answer.userError === 'string' && !['VALID', 'INVALID'].includes(answer.userError))) return nothing;
    const result = { ...nothing, valid: answer.isValid, checked: true };
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(id, result);
    return result;
  } catch {
    return nothing;
  }
}
