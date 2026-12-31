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
    payment: 'Payment', discount: 'Discount', downloads: 'Your downloads (the links expire on {date}, at most {count} times each):',
    invoice: 'Your invoice is attached.', credit: 'Order {number}: correction of your invoice', creditText: 'We have corrected the invoice of your order {number}. The correction is attached.',
    refunded: 'Refunded amount', withdrawalForm: 'You can withdraw from this contract here',
    withdrawal: 'Order {number}: we received your withdrawal', withdrawalText: 'We received your withdrawal from the contract of order {number} on {date}.',
    withdrawalName: 'Name', withdrawalReason: 'Reason',
  },
  company: 'Company (optional)', vatId: 'VAT ID (optional, for companies in the EU)', coupon: 'Coupon code (optional)', apply: 'Apply',
  discount: 'Discount', taxIncluded: 'incl. {rate}% VAT', taxAdded: 'plus {rate}% VAT', couponApplied: 'The coupon {code} is applied.',
  couponInvalid: 'This coupon cannot be used.', couponUsedUp: 'This coupon has been used up.', couponMinimum: 'This coupon needs a subtotal of at least {amount}.',
  vatValid: 'The VAT ID is confirmed: no VAT is charged (reverse charge).', vatInvalid: 'The VAT ID could not be confirmed, so VAT is charged.',
  noTax: 'Ordering to this country is not possible at the moment.',
  consent: 'I agree that the digital content is provided before the end of the withdrawal period, and I know that I lose my right of withdrawal by this.',
  consentNeeded: 'Please agree to the immediate provision of the digital content.',
  smallBusinessNote: 'No VAT is charged under the small business rule.',
  reverseChargeNote: 'Reverse charge: the recipient owes the VAT.',
  exportNote: 'Tax-exempt export delivery.',
  withdraw: {
    title: 'Withdraw from a contract', intro: 'You can withdraw from your order here.', number: 'Order number', email: 'Email of the order',
    name: 'Your name', reason: 'Reason (optional)', next: 'Continue', confirm: 'Confirm withdrawal', back: 'Back',
    check: 'Please check and confirm your withdrawal.', done: 'We received your withdrawal. A confirmation was sent by email.',
  },
  document: {
    invoice: 'Invoice', credit: 'Invoice correction', number: 'Number', date: 'Date', delivered: 'Date of delivery', order: 'Order', refersTo: 'Corrects invoice',
    item: 'Item', quantity: 'Qty', net: 'Net', rate: 'VAT', gross: 'Gross', totalNet: 'Total net', tax: 'VAT {rate}% on {net}', total: 'Total',
    vatId: 'VAT ID', taxNumber: 'Tax number', paid: 'Paid by {payment}.', reason: 'Reason', page: 'Page',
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
    payment: 'Zahlung', discount: 'Rabatt', downloads: 'Ihre Downloads (die Links laufen am {date} ab, höchstens {count} Mal je Link):',
    invoice: 'Ihre Rechnung ist angehängt.', credit: 'Bestellung {number}: Rechnungskorrektur', creditText: 'Wir haben die Rechnung zu Ihrer Bestellung {number} korrigiert. Die Korrektur ist angehängt.',
    refunded: 'Erstatteter Betrag', withdrawalForm: 'Hier können Sie den Vertrag widerrufen',
    withdrawal: 'Bestellung {number}: Ihr Widerruf ist eingegangen', withdrawalText: 'Ihr Widerruf des Vertrags zur Bestellung {number} ist am {date} bei uns eingegangen.',
    withdrawalName: 'Name', withdrawalReason: 'Grund',
  },
  company: 'Firma (optional)', vatId: 'USt-IdNr. (optional, für Unternehmen in der EU)', coupon: 'Gutscheincode (optional)', apply: 'Einlösen',
  discount: 'Rabatt', taxIncluded: 'inkl. {rate}% MwSt.', taxAdded: 'zzgl. {rate}% MwSt.', couponApplied: 'Der Gutschein {code} ist eingelöst.',
  couponInvalid: 'Dieser Gutschein kann nicht verwendet werden.', couponUsedUp: 'Dieser Gutschein ist aufgebraucht.', couponMinimum: 'Dieser Gutschein gilt ab einer Zwischensumme von {amount}.',
  vatValid: 'Die USt-IdNr. ist bestätigt: Es wird keine MwSt. berechnet (Reverse Charge).', vatInvalid: 'Die USt-IdNr. konnte nicht bestätigt werden, daher wird MwSt. berechnet.',
  noTax: 'Bestellungen in dieses Land sind zurzeit nicht möglich.',
  consent: 'Ich stimme zu, dass die digitalen Inhalte vor Ablauf der Widerrufsfrist bereitgestellt werden, und weiß, dass ich dadurch mein Widerrufsrecht verliere.',
  consentNeeded: 'Bitte stimmen Sie der sofortigen Bereitstellung der digitalen Inhalte zu.',
  smallBusinessNote: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
  reverseChargeNote: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).',
  exportNote: 'Steuerfreie Ausfuhrlieferung.',
  withdraw: {
    title: 'Vertrag widerrufen', intro: 'Hier können Sie Ihre Bestellung widerrufen.', number: 'Bestellnummer', email: 'E-Mail der Bestellung',
    name: 'Ihr Name', reason: 'Grund (optional)', next: 'Weiter', confirm: 'Widerruf bestätigen', back: 'Zurück',
    check: 'Bitte prüfen und bestätigen Sie Ihren Widerruf.', done: 'Ihr Widerruf ist eingegangen. Eine Bestätigung wurde per E-Mail gesendet.',
  },
  document: {
    invoice: 'Rechnung', credit: 'Rechnungskorrektur', number: 'Nummer', date: 'Datum', delivered: 'Lieferdatum', order: 'Bestellung', refersTo: 'Korrektur zur Rechnung',
    item: 'Artikel', quantity: 'Menge', net: 'Netto', rate: 'MwSt.', gross: 'Brutto', totalNet: 'Gesamt netto', tax: 'MwSt. {rate}% auf {net}', total: 'Gesamtbetrag',
    vatId: 'USt-IdNr.', taxNumber: 'Steuernummer', paid: 'Bezahlt per {payment}.', reason: 'Grund', page: 'Seite',
  },
};

export const TEXTS: Record<Language, Texts> = { en, de };
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
