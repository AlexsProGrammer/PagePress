// How an order is paid. The shop brings bank transfer and Stripe Checkout; a plugin adds others with
// the filter `shop.payment.providers`. Card data never reaches this server

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Language } from './texts.js';

export interface PaymentOrder {
  id: string;
  number: number;
  email: string;
  currency: string;
  /** The amount to pay, in the smallest unit */
  total: number;
  shippingLabel: string;
  shippingTotal: number;
  items: Array<{ title: string; unitPrice: number; quantity: number }>;
  createdAt: number;
}

export interface PaymentStart {
  /** The hosted payment page of the provider */
  redirectUrl?: string;
  reference: string;
}

/** What a webhook says. The shop checks amount and currency against the order */
export interface PaymentEvent {
  /** Of the provider. An event is handled once */
  id: string;
  type: 'paid' | 'expired' | 'refunded';
  orderId?: string;
  /** The reference of the payment, for events that do not name the order */
  intent?: string;
  amount?: number;
  currency?: string;
}

export interface PaymentProvider {
  id: string;
  label: (language: Language) => string;
  /** Paid outside the site. The merchant marks the order as paid; nothing expires */
  manual?: boolean;
  enabled: () => Promise<boolean>;
  /** Must give the same payment when called again for the same order */
  createPayment: (order: PaymentOrder, urls: { success: string; cancel: string }) => Promise<PaymentStart>;
  /** Close the payment page, so that it cannot be paid later. `paid` when it was paid already */
  cancelPayment?: (reference: string) => Promise<'cancelled' | 'paid'>;
  /** Check the signature first, and throw when it does not fit */
  handleWebhook?: (request: { header: (name: string) => string | undefined; rawBody: string }) => Promise<PaymentEvent[]>;
  /** `amount` may be a part. `before` is what was refunded already, so that a repeat is one refund */
  refund: (payment: { orderId: string; reference: string; intent: string | null; amount: number; before?: number }) => Promise<void>;
  /** Lines shown after ordering and in the confirmation, such as bank details */
  instructions?: (order: { number: number }, language: Language) => Promise<string[]>;
}

export class PaymentError extends Error {
  statusCode = 400;
}

const TOLERANCE_SECONDS = 300;

/** The `Stripe-Signature` header: `t=<time>,v1=<hex HMAC of "time.body">` */
export function verifyStripeSignature(header: string | undefined, body: string, secret: string, now = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const parts = header.split(',').map((part) => part.split('='));
  const time = parts.find(([key]) => key === 't')?.[1];
  if (!time || !/^\d+$/.test(time) || Math.abs(now - Number(time)) > TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${time}.${body}`).digest('hex'));
  return parts.some(([key, value]) => {
    const given = Buffer.from(value ?? '');
    return key === 'v1' && given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Only tests may point somewhere else, so that a wrong setting can never send the key elsewhere */
const apiBase = () => (process.env.NODE_ENV === 'test' && process.env.SHOP_STRIPE_API_BASE) || 'https://api.stripe.com';

interface Session {
  id: string;
  url?: string;
  status?: 'open' | 'complete' | 'expired';
  payment_status?: string;
}

interface StripeEvent {
  id: string;
  type: string;
  data: {
    object: {
      payment_status?: string;
      metadata?: { order_id?: string };
      amount_total?: number;
      currency?: string;
      amount?: number;
      amount_refunded?: number;
      payment_intent?: string | null;
    };
  };
}

export function stripeProvider(keys: () => Promise<{ secretKey: string; webhookSecret: string }>): PaymentProvider {
  async function api<T>(method: 'GET' | 'POST', path: string, params?: URLSearchParams, idempotencyKey?: string): Promise<T> {
    const { secretKey } = await keys();
    // An outage of Stripe is not a fault of the shop
    const unreachable = () => { throw new PaymentError('Stripe cannot be reached'); };
    const response = await fetch(`${apiBase()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        ...(params && { 'Content-Type': 'application/x-www-form-urlencoded' }),
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
      },
      body: params?.toString(),
      signal: AbortSignal.timeout(15_000),
    }).catch(unreachable);
    const data = await response.json().catch(unreachable) as T & { error?: { message?: string } };
    if (!response.ok) throw new PaymentError(`Stripe: ${data.error?.message ?? response.status}`);
    return data;
  }

  return {
    id: 'stripe',
    label: (language) => (language === 'de' ? 'Karte und weitere Zahlarten (Stripe)' : 'Card and other ways (Stripe)'),
    enabled: async () => {
      const { secretKey, webhookSecret } = await keys();
      return !!secretKey && !!webhookSecret;
    },

    async createPayment(order, urls) {
      const currency = order.currency.toLowerCase();
      const params = new URLSearchParams({
        mode: 'payment',
        success_url: urls.success,
        cancel_url: urls.cancel,
        client_reference_id: order.id,
        customer_email: order.email,
        'metadata[order_id]': order.id,
        'payment_intent_data[metadata][order_id]': order.id,
        // Stripe wants at least 30 minutes
        expires_at: String(order.createdAt + 31 * 60),
      });
      const lines = [...order.items.map((item) => ({ name: item.title, amount: item.unitPrice, quantity: item.quantity }))];
      if (order.shippingTotal > 0) lines.push({ name: order.shippingLabel, amount: order.shippingTotal, quantity: 1 });
      // A filter may have changed the total. Then one line carries it, so that Stripe asks for exactly that
      const sum = lines.reduce((total, line) => total + line.amount * line.quantity, 0);
      const sent = sum === order.total ? lines : [{ name: `Order ${order.number}`, amount: order.total, quantity: 1 }];
      sent.forEach((line, index) => {
        params.set(`line_items[${index}][price_data][currency]`, currency);
        params.set(`line_items[${index}][price_data][unit_amount]`, String(line.amount));
        params.set(`line_items[${index}][price_data][product_data][name]`, line.name);
        params.set(`line_items[${index}][quantity]`, String(line.quantity));
      });
      const session = await api<Session>('POST', '/v1/checkout/sessions', params, `checkout-${order.id}`);
      if (!session.url || !/^https?:\/\//.test(session.url)) throw new PaymentError('Stripe gave no payment page');
      return { redirectUrl: session.url, reference: session.id };
    },

    async cancelPayment(reference) {
      const path = `/v1/checkout/sessions/${encodeURIComponent(reference)}`;
      try {
        await api('POST', `${path}/expire`, new URLSearchParams());
        return 'cancelled';
      } catch (error) {
        const session = await api<Session>('GET', path);
        if (session.status === 'expired') return 'cancelled';
        if (session.status === 'complete') return 'paid';
        throw error;
      }
    },

    async handleWebhook({ header, rawBody }) {
      const { webhookSecret } = await keys();
      if (!verifyStripeSignature(header('stripe-signature'), rawBody, webhookSecret)) throw new PaymentError('The signature does not fit');
      const event = JSON.parse(rawBody) as StripeEvent;
      const object = event.data.object;
      const base = { id: event.id, orderId: object.metadata?.order_id, intent: object.payment_intent ?? undefined, currency: object.currency };
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        // Some ways of paying confirm later, with their own event
        return object.payment_status === 'paid' ? [{ ...base, type: 'paid', amount: object.amount_total }] : [];
      }
      if (event.type === 'checkout.session.expired') return [{ ...base, type: 'expired' }];
      if (event.type === 'charge.refunded' && object.amount !== undefined && object.amount_refunded === object.amount) {
        return [{ ...base, type: 'refunded', amount: object.amount }];
      }
      return [];
    },

    async refund({ orderId, intent, amount, before = 0 }) {
      if (!intent) throw new PaymentError('The payment is not known to Stripe yet');
      await api('POST', '/v1/refunds', new URLSearchParams({ payment_intent: intent, amount: String(amount) }), `refund-${orderId}-${before}-${amount}`);
    },
  };
}

export function bankProvider(account: () => Promise<{ holder: string; iban: string; bic: string }>): PaymentProvider {
  return {
    id: 'bank',
    label: (language) => (language === 'de' ? 'Überweisung (Vorkasse)' : 'Bank transfer (pay in advance)'),
    manual: true,
    enabled: async () => !!(await account()).iban,
    createPayment: async (order) => ({ reference: `order-${order.number}` }),
    // The money is sent back by hand
    refund: async () => undefined,
    instructions: async (order, language) => {
      const { holder, iban, bic } = await account();
      const de = language === 'de';
      return [
        de ? 'Bitte überweisen Sie den Gesamtbetrag auf dieses Konto:' : 'Please transfer the total to this account:',
        ...(holder ? [`${de ? 'Kontoinhaber' : 'Account holder'}: ${holder}`] : []),
        `IBAN: ${iban}`,
        ...(bic ? [`BIC: ${bic}`] : []),
        `${de ? 'Verwendungszweck' : 'Reference'}: ${order.number}`,
      ];
    },
  };
}
