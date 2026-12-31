CREATE TABLE plg_shop_products (
  product_id TEXT PRIMARY KEY,
  options TEXT NOT NULL DEFAULT '[]',
  length INTEGER,
  width INTEGER,
  height INTEGER
);
CREATE TABLE plg_shop_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  sku TEXT,
  price INTEGER NOT NULL DEFAULT 0,
  compare_price INTEGER,
  tax_class TEXT NOT NULL DEFAULT 'standard',
  weight INTEGER,
  track_stock INTEGER NOT NULL DEFAULT 0,
  options TEXT NOT NULL DEFAULT '{}',
  image TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX plg_shop_variants_product ON plg_shop_variants (product_id);
CREATE UNIQUE INDEX plg_shop_variants_sku ON plg_shop_variants (sku) WHERE sku IS NOT NULL;
CREATE TABLE plg_shop_stock (
  variant_id TEXT PRIMARY KEY,
  quantity INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE plg_shop_stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  user_name TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX plg_shop_stock_movements_variant ON plg_shop_stock_movements (variant_id, id);
-- Stock is only ever changed by a movement, so every number can be explained
CREATE TRIGGER plg_shop_stock_apply AFTER INSERT ON plg_shop_stock_movements
BEGIN
  INSERT INTO plg_shop_stock (variant_id, quantity) VALUES (NEW.variant_id, NEW.delta)
  ON CONFLICT (variant_id) DO UPDATE SET quantity = quantity + NEW.delta;
END;
