-- Tax, shipping zones, coupons, invoices, refunds, parcels, downloads and withdrawals
ALTER TABLE plg_shop_variants ADD COLUMN shipping_class TEXT NOT NULL DEFAULT '';
ALTER TABLE plg_shop_variants ADD COLUMN delivery TEXT NOT NULL DEFAULT 'shipping';
ALTER TABLE plg_shop_orders ADD COLUMN company TEXT NOT NULL DEFAULT '';
ALTER TABLE plg_shop_orders ADD COLUMN vat_id TEXT NOT NULL DEFAULT '';
ALTER TABLE plg_shop_orders ADD COLUMN discount_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plg_shop_orders ADD COLUMN tax_total INTEGER NOT NULL DEFAULT 0;
-- How the tax was calculated, as it was on the day of the order. Null for orders of before
ALTER TABLE plg_shop_orders ADD COLUMN tax TEXT;
ALTER TABLE plg_shop_orders ADD COLUMN coupon_code TEXT NOT NULL DEFAULT '';
ALTER TABLE plg_shop_orders ADD COLUMN withdrawal_waived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plg_shop_order_items ADD COLUMN delivery TEXT NOT NULL DEFAULT 'shipping';
ALTER TABLE plg_shop_order_items ADD COLUMN restocked INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER plg_shop_restock_guard BEFORE UPDATE OF restocked ON plg_shop_order_items
WHEN NEW.restocked > NEW.quantity OR NEW.restocked < OLD.restocked
BEGIN
  SELECT RAISE(ABORT, 'shop_restocked');
END;

CREATE TABLE plg_shop_tax_rates (
  country TEXT NOT NULL,
  tax_class TEXT NOT NULL,
  rate INTEGER NOT NULL,
  valid_from TEXT NOT NULL,
  PRIMARY KEY (country, tax_class, valid_from)
);
CREATE TABLE plg_shop_config (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE plg_shop_coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  value INTEGER NOT NULL,
  starts_at TEXT NOT NULL DEFAULT '',
  ends_at TEXT NOT NULL DEFAULT '',
  min_amount INTEGER NOT NULL DEFAULT 0,
  product_ids TEXT NOT NULL DEFAULT '[]',
  max_uses INTEGER NOT NULL DEFAULT 0,
  max_per_customer INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE plg_shop_coupon_uses (
  order_id TEXT PRIMARY KEY,
  coupon_id TEXT NOT NULL,
  email_hash TEXT NOT NULL
);
CREATE INDEX plg_shop_coupon_uses_coupon ON plg_shop_coupon_uses (coupon_id, email_hash);
-- The uses are counted in the transaction of the order, so that a limit cannot be passed
CREATE TRIGGER plg_shop_coupon_guard BEFORE INSERT ON plg_shop_coupon_uses
WHEN EXISTS (SELECT 1 FROM plg_shop_coupons c WHERE c.id = NEW.coupon_id AND (
  (c.max_uses > 0 AND (SELECT COUNT(*) FROM plg_shop_coupon_uses u WHERE u.coupon_id = c.id) >= c.max_uses)
  OR (c.max_per_customer > 0 AND (SELECT COUNT(*) FROM plg_shop_coupon_uses u WHERE u.coupon_id = c.id AND u.email_hash = NEW.email_hash) >= c.max_per_customer)
))
BEGIN
  SELECT RAISE(ABORT, 'shop_coupon_used_up');
END;

CREATE TABLE plg_shop_refunds (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  user_name TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX plg_shop_refunds_order ON plg_shop_refunds (order_id);
CREATE TRIGGER plg_shop_refund_guard BEFORE INSERT ON plg_shop_refunds
WHEN NEW.amount + COALESCE((SELECT SUM(amount) FROM plg_shop_refunds WHERE order_id = NEW.order_id), 0)
  > COALESCE((SELECT total FROM plg_shop_orders WHERE id = NEW.order_id), 0)
BEGIN
  SELECT RAISE(ABORT, 'shop_refund_too_high');
END;

-- Orders refunded before this had no record of the amount
INSERT INTO plg_shop_refunds (id, order_id, amount, created_at)
  SELECT lower(hex(randomblob(16))), id, total, created_at FROM plg_shop_orders WHERE status = 'refunded';

INSERT INTO plg_shop_counters (name, value) VALUES ('invoice', 0);
CREATE TABLE plg_shop_invoices (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  label TEXT NOT NULL,
  order_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  -- Which correction of the order it is; 0 is the invoice. Two cannot take the same place
  seq INTEGER NOT NULL,
  data TEXT NOT NULL,
  pdf BLOB,
  pdf_sha TEXT,
  xml TEXT,
  xml_sha TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (order_id, seq)
);
-- An invoice never changes: the files are added once, and nothing is deleted
CREATE TRIGGER plg_shop_invoice_frozen BEFORE UPDATE ON plg_shop_invoices
WHEN (OLD.pdf IS NOT NULL AND (NEW.pdf IS NOT OLD.pdf OR NEW.pdf_sha IS NOT OLD.pdf_sha))
  OR (OLD.xml IS NOT NULL AND (NEW.xml IS NOT OLD.xml OR NEW.xml_sha IS NOT OLD.xml_sha))
  OR NEW.id IS NOT OLD.id OR NEW.number IS NOT OLD.number OR NEW.label IS NOT OLD.label
  OR NEW.order_id IS NOT OLD.order_id OR NEW.kind IS NOT OLD.kind OR NEW.seq IS NOT OLD.seq
  OR NEW.data IS NOT OLD.data OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'shop_invoice_frozen');
END;
CREATE TRIGGER plg_shop_invoice_kept BEFORE DELETE ON plg_shop_invoices
BEGIN
  SELECT RAISE(ABORT, 'shop_invoice_frozen');
END;

CREATE TABLE plg_shop_parcels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  carrier TEXT NOT NULL DEFAULT '',
  tracking TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX plg_shop_parcels_order ON plg_shop_parcels (order_id);
INSERT INTO plg_shop_parcels (order_id, tracking) SELECT id, tracking FROM plg_shop_orders WHERE tracking <> '';

CREATE TABLE plg_shop_files (
  variant_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL
);
CREATE TABLE plg_shop_downloads (
  token_hash TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL
);
CREATE INDEX plg_shop_downloads_order ON plg_shop_downloads (order_id);

CREATE TABLE plg_shop_withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  name TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX plg_shop_withdrawals_order ON plg_shop_withdrawals (order_id);
