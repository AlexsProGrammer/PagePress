// What customers read, per language of the checkout

export const LANGUAGES = ['en', 'de'] as const;
export type Language = (typeof LANGUAGES)[number];

const en = {
  cart: 'Cart', emptyCart: 'Your cart is empty.', add: 'Add to cart', added: 'Added to the cart', viewCart: 'View cart',
  toCheckout: 'Go to checkout', close: 'Close', remove: 'Remove', quantity: 'Quantity', unitPrice: 'Price', lineTotal: 'Total',
  subtotal: 'Subtotal', shipping: 'Shipping', total: 'Total amount', included: 'Prices include tax.', loading: 'Loading…',
  contact: '1. Contact', address: '2. Address', delivery: '3. Shipping', payment: '4. Payment', overview: '5. Overview',
  email: 'Email', name: 'Full name', phone: 'Phone (optional)', street: 'Street and number', zip: 'Postcode', city: 'City',
  country: 'Country code (such as DE)', billing: 'The invoice goes to another address', note: 'Note for us (optional)',
  order: 'Order with obligation to pay', legal: 'By ordering you agree to the terms. Please read the information on your right of withdrawal.',
  terms: 'Terms', withdrawal: 'Right of withdrawal', privacy: 'Privacy', unavailable: 'No longer available',
  changedPrice: 'The price of {title} changed from {old} to {new}.', changedStock: 'Only {new} of {title} are available. The quantity was changed.',
  gone: '{title} is no longer available.', thanks: 'Thank you for your order', orderNumber: 'Order number', status: 'Status',
  waiting: 'We are waiting for the confirmation of your payment.', paid: 'Your payment has arrived.',
  cancelled: 'The payment was cancelled. Your cart is still here.', noCheckout: 'Ordering is not possible at the moment.',
  failed: 'That did not work. Please try again.',
  statuses: { pending: 'Waiting for payment', paid: 'Paid', processing: 'Being prepared', shipped: 'Shipped', completed: 'Completed', cancelled: 'Cancelled', refunded: 'Refunded' },
  mail: {
    confirmation: 'Order {number}: confirmation', confirmationText: 'Thank you for your order {number}.',
    paid: 'Order {number}: payment received', paidText: 'Your payment for order {number} has arrived.',
    shipped: 'Order {number}: on its way', shippedText: 'Your order {number} has been sent.', tracking: 'Tracking number',
    cancelled: 'Order {number}: cancelled', cancelledText: 'Your order {number} has been cancelled.', address: 'Delivery to',
    payment: 'Payment',
  },
};

export type Texts = typeof en;

const de: Texts = {
  cart: 'Warenkorb', emptyCart: 'Ihr Warenkorb ist leer.', add: 'In den Warenkorb', added: 'In den Warenkorb gelegt', viewCart: 'Warenkorb ansehen',
  toCheckout: 'Zur Kasse', close: 'Schließen', remove: 'Entfernen', quantity: 'Menge', unitPrice: 'Preis', lineTotal: 'Summe',
  subtotal: 'Zwischensumme', shipping: 'Versandkosten', total: 'Gesamtbetrag', included: 'Alle Preise inkl. gesetzlicher MwSt.', loading: 'Wird geladen…',
  contact: '1. Kontakt', address: '2. Adresse', delivery: '3. Versand', payment: '4. Zahlung', overview: '5. Bestellübersicht',
  email: 'E-Mail', name: 'Vor- und Nachname', phone: 'Telefon (optional)', street: 'Straße und Hausnummer', zip: 'Postleitzahl', city: 'Ort',
  country: 'Land (Kürzel, z. B. DE)', billing: 'Abweichende Rechnungsadresse', note: 'Anmerkung (optional)',
  order: 'Zahlungspflichtig bestellen', legal: 'Mit Ihrer Bestellung gelten unsere AGB. Bitte beachten Sie die Widerrufsbelehrung.',
  terms: 'AGB', withdrawal: 'Widerrufsbelehrung', privacy: 'Datenschutz', unavailable: 'Nicht mehr verfügbar',
  changedPrice: 'Der Preis von {title} hat sich von {old} auf {new} geändert.', changedStock: 'Von {title} sind nur noch {new} verfügbar. Die Menge wurde angepasst.',
  gone: '{title} ist nicht mehr verfügbar.', thanks: 'Vielen Dank für Ihre Bestellung', orderNumber: 'Bestellnummer', status: 'Status',
  waiting: 'Wir warten auf die Bestätigung Ihrer Zahlung.', paid: 'Ihre Zahlung ist eingegangen.',
  cancelled: 'Die Zahlung wurde abgebrochen. Ihr Warenkorb ist noch da.', noCheckout: 'Zurzeit kann nicht bestellt werden.',
  failed: 'Das hat nicht geklappt. Bitte versuchen Sie es erneut.',
  statuses: { pending: 'Wartet auf Zahlung', paid: 'Bezahlt', processing: 'In Bearbeitung', shipped: 'Versendet', completed: 'Abgeschlossen', cancelled: 'Storniert', refunded: 'Erstattet' },
  mail: {
    confirmation: 'Bestellung {number}: Bestätigung', confirmationText: 'Vielen Dank für Ihre Bestellung {number}.',
    paid: 'Bestellung {number}: Zahlung eingegangen', paidText: 'Ihre Zahlung zur Bestellung {number} ist eingegangen.',
    shipped: 'Bestellung {number}: unterwegs', shippedText: 'Ihre Bestellung {number} wurde versendet.', tracking: 'Sendungsnummer',
    cancelled: 'Bestellung {number}: storniert', cancelledText: 'Ihre Bestellung {number} wurde storniert.', address: 'Lieferung an',
    payment: 'Zahlung',
  },
};

export const TEXTS: Record<Language, Texts> = { en, de };
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
