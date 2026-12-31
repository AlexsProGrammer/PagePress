CREATE TABLE plg_shop_carts (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE plg_shop_cart_items (
  cart_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  title_seen TEXT NOT NULL,
  price_seen INTEGER NOT NULL,
  PRIMARY KEY (cart_id, variant_id)
);
CREATE TABLE plg_shop_counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
INSERT INTO plg_shop_counters (name, value) VALUES ('order', 0);
CREATE TABLE plg_shop_orders (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  cart_id TEXT NOT NULL,
  status TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  shipping_address TEXT NOT NULL,
  billing_address TEXT,
  currency TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  shipping_total INTEGER NOT NULL,
  total INTEGER NOT NULL,
  shipping_method TEXT NOT NULL,
  shipping_label TEXT NOT NULL,
  payment_provider TEXT NOT NULL,
  prices_include_tax INTEGER NOT NULL,
  language TEXT NOT NULL,
  customer_note TEXT NOT NULL DEFAULT '',
  tracking TEXT NOT NULL DEFAULT '',
  attention TEXT NOT NULL DEFAULT '',
  confirmed INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX plg_shop_orders_cart ON plg_shop_orders (cart_id, status);
CREATE INDEX plg_shop_orders_ip ON plg_shop_orders (ip_hash, created_at);
CREATE TABLE plg_shop_order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  title TEXT NOT NULL,
  label TEXT NOT NULL,
  sku TEXT,
  unit_price INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  line_total INTEGER NOT NULL,
  tax_class TEXT NOT NULL,
  reserved INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX plg_shop_order_items_order ON plg_shop_order_items (order_id);
CREATE TABLE plg_shop_order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  user_name TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX plg_shop_order_events_order ON plg_shop_order_events (order_id, id);
CREATE TABLE plg_shop_payments (
  order_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  reference TEXT NOT NULL,
  intent TEXT,
  redirect_url TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE plg_shop_webhook_events (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE plg_shop_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- An order takes stock with a guarded movement, which fails the whole order when there is not enough
ALTER TABLE plg_shop_stock_movements ADD COLUMN guarded INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER plg_shop_stock_guard BEFORE INSERT ON plg_shop_stock_movements
WHEN NEW.guarded = 1 AND COALESCE((SELECT quantity FROM plg_shop_stock WHERE variant_id = NEW.variant_id), 0) + NEW.delta < 0
BEGIN
  SELECT RAISE(ABORT, 'shop_out_of_stock');
END;
