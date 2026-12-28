import "server-only";

import Database from "better-sqlite3";
import { COUNTED_ORDER } from "./order-totals";
import { hashPassword } from "./credentials";
import { getDatabasePath } from "./storage";

let connection: Database.Database | undefined;

export function getDb() {
  if (connection) return connection;

  // Route modules are also imported during next build. Open SQLite on first use.
  const db = new Database(getDatabasePath());
  try {
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.transaction(() => {
      // Check the version after taking the write lock, including on concurrent starts.
      const version = db.pragma("user_version", { simple: true }) as number;
      if (version === 0) migrateToV1(db);
      if (version === 0 || version === 1) {
        migrateToV2(db);
      }
      if (version >= 0 && version < 3) {
        migrateToV3(db);
      }
      if (version >= 0 && version < 4) {
        migrateToV4(db);
      }
      if (version >= 0 && version < 5) {
        migrateToV5(db);
      }
      if (version >= 0 && version < 6) {
        // Preserve POS ranks. Until the first manual move, keep the count-based display.
        const columns = db.pragma("table_info(categories)") as { name: string }[];
        if (!columns.some(column => column.name === "admin_position")) {
          db.exec("ALTER TABLE categories ADD COLUMN admin_position INTEGER");
        }
      }
      if (version >= 0 && version < 7) {
        migrateToV7(db);
        db.pragma("user_version = 7");
      } else if (version !== 7) {
        throw new Error(`Unsupported SQLite schema version: ${version}`);
      }
    }).immediate();
    connection = db;
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

function migrateToV7(db: Database.Database) {
  for (const [table, column, definition] of [
    ["modifier_groups", "manual_rules", "INTEGER NOT NULL DEFAULT 0"],
    ["modifier_groups", "is_hidden", "INTEGER NOT NULL DEFAULT 0"],
    ["modifier_options", "auto_triggers", "TEXT NOT NULL DEFAULT ''"],
  ]) {
    const columns = db.pragma(`table_info(${table})`) as { name: string }[];
    if (!columns.some(field => field.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
}

function migrateToV5(db: Database.Database) {
  const columns = new Set((db.pragma("table_info(products)") as {name: string}[]).map(row => row.name));
  if (!columns.has("stock")) {
    db.exec("ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 0");
  }
  // A new iiko item has no reported count. Once limited, zero means sold out.
  if (!columns.has("stock_limited")) {
    db.exec("ALTER TABLE products ADD COLUMN stock_limited INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE products SET stock_limited = 1 WHERE stock > 0");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS stock_reservations (
    external_id TEXT NOT NULL,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    PRIMARY KEY(external_id, product_id)
  )`);
}

const createTables = `
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poster_id TEXT UNIQUE,
    iiko_id TEXT UNIQUE,
    name_ru TEXT NOT NULL,
    name_uz TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    image_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    synced_from_poster INTEGER NOT NULL DEFAULT 0,
    synced_from_iiko INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poster_id TEXT UNIQUE,
    iiko_id TEXT UNIQUE,
    category_id INTEGER,
    title_ru TEXT NOT NULL,
    title_uz TEXT NOT NULL,
    description_title_ru TEXT,
    description_title_uz TEXT,
    description_text_ru TEXT,
    description_text_uz TEXT,
    price INTEGER NOT NULL DEFAULT 0,
    price_text_ru TEXT,
    price_text_uz TEXT,
    pricing_mode TEXT NOT NULL DEFAULT 'quantity',
    stock INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_popular INTEGER NOT NULL DEFAULT 0,
    synced_from_poster INTEGER NOT NULL DEFAULT 0,
    synced_from_iiko INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS product_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    url TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS portion_options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    label_ru TEXT NOT NULL,
    label_uz TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS banners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title_ru TEXT NOT NULL,
    title_uz TEXT NOT NULL,
    image_url TEXT NOT NULL,
    banner_type TEXT NOT NULL DEFAULT 'image',
    use_target_image INTEGER NOT NULL DEFAULT 0,
    target_product_id INTEGER,
    target_category_id INTEGER,
    link_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    cafe_name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    work_hours TEXT NOT NULL DEFAULT '',
    delivery_zone_enabled INTEGER NOT NULL DEFAULT 0,
    delivery_center_lat REAL NOT NULL DEFAULT 41.3111,
    delivery_center_lng REAL NOT NULL DEFAULT 69.2797,
    delivery_radius_km REAL NOT NULL DEFAULT 10,
    delivery_fee INTEGER NOT NULL DEFAULT 0,
    min_order INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'сум',
    bonus_enabled INTEGER NOT NULL DEFAULT 1,
    bonus_percent REAL NOT NULL DEFAULT 0,
    bonus_redeem_amount INTEGER NOT NULL DEFAULT 0,
    card_payment_enabled INTEGER NOT NULL DEFAULT 1,
    cash_payment_enabled INTEGER NOT NULL DEFAULT 1,
    card_payment_text TEXT NOT NULL DEFAULT '',
    payme_qr_image_url TEXT NOT NULL DEFAULT '',
    click_qr_image_url TEXT NOT NULL DEFAULT '',
    support_phone TEXT NOT NULL DEFAULT '',
    instagram TEXT NOT NULL DEFAULT '',
    telegram TEXT NOT NULL DEFAULT '',
    splash_image_url TEXT NOT NULL DEFAULT '',
    splash_title_ru TEXT NOT NULL DEFAULT '',
    splash_title_uz TEXT NOT NULL DEFAULT '',
    splash_subtitle_ru TEXT NOT NULL DEFAULT '',
    splash_subtitle_uz TEXT NOT NULL DEFAULT '',
    splash_show_once INTEGER NOT NULL DEFAULT 1,
    catalog_mode TEXT NOT NULL DEFAULT 'real',
    mobile_api_key TEXT NOT NULL DEFAULT '',
    plum_base_url TEXT NOT NULL DEFAULT 'https://pay.myuzcard.uz',
    plum_username TEXT NOT NULL DEFAULT '',
    plum_password TEXT NOT NULL DEFAULT '',
    eskiz_enabled INTEGER NOT NULL DEFAULT 0,
    eskiz_email TEXT NOT NULL DEFAULT '',
    eskiz_password TEXT NOT NULL DEFAULT '',
    eskiz_from TEXT NOT NULL DEFAULT '4546',
    eskiz_callback_url TEXT NOT NULL DEFAULT '',
    eskiz_notify_on_register INTEGER NOT NULL DEFAULT 1,
    eskiz_notify_on_order_created INTEGER NOT NULL DEFAULT 1,
    eskiz_notify_on_order_status INTEGER NOT NULL DEFAULT 1,
    eskiz_token TEXT NOT NULL DEFAULT '',
    eskiz_token_expires_at TEXT NOT NULL DEFAULT '',
    cashier_username TEXT NOT NULL DEFAULT '',
    cashier_password TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS poster_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    account_name TEXT NOT NULL DEFAULT '',
    access_token TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    use_token INTEGER NOT NULL DEFAULT 1,
    import_categories INTEGER NOT NULL DEFAULT 1,
    import_products INTEGER NOT NULL DEFAULT 1,
    import_images INTEGER NOT NULL DEFAULT 1,
    is_connected INTEGER NOT NULL DEFAULT 0,
    last_sync_at TEXT,
    last_sync_status TEXT NOT NULL DEFAULT '',
    last_sync_error TEXT NOT NULL DEFAULT '',
    send_orders_to_poster INTEGER NOT NULL DEFAULT 0,
    order_spot_id TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS iiko_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    base_url TEXT NOT NULL DEFAULT 'https://api-ru.iiko.services',
    app_id TEXT NOT NULL DEFAULT '',
    client_secret TEXT NOT NULL DEFAULT '',
    api_login TEXT NOT NULL DEFAULT '',
    organization_id TEXT NOT NULL DEFAULT '',
    terminal_group_id TEXT NOT NULL DEFAULT '',
    order_type_id TEXT NOT NULL DEFAULT '',
    payment_type_id TEXT NOT NULL DEFAULT '',
    payment_type_kind TEXT NOT NULL DEFAULT 'Card',
    import_categories INTEGER NOT NULL DEFAULT 1,
    import_products INTEGER NOT NULL DEFAULT 1,
    import_images INTEGER NOT NULL DEFAULT 1,
    auto_sync_enabled INTEGER NOT NULL DEFAULT 0,
    auto_sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
    send_orders_to_iiko INTEGER NOT NULL DEFAULT 0,
    menu_revision INTEGER NOT NULL DEFAULT 0,
    is_connected INTEGER NOT NULL DEFAULT 0,
    last_sync_at TEXT,
    last_sync_status TEXT NOT NULL DEFAULT '',
    last_sync_error TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    external_id TEXT UNIQUE,
    customer_name TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    address_text TEXT NOT NULL DEFAULT '',
    subtotal INTEGER NOT NULL DEFAULT 0,
    delivery_fee INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    bonus_earned INTEGER NOT NULL DEFAULT 0,
    bonus_applied INTEGER NOT NULL DEFAULT 0,
    accepted_at TEXT,
    on_way_at TEXT,
    delivered_at TEXT,
    canceled_at TEXT,
    cancel_reason TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'mobile',
    poster_incoming_order_id TEXT NOT NULL DEFAULT '',
    poster_transaction_id TEXT NOT NULL DEFAULT '',
    poster_sync_status TEXT NOT NULL DEFAULT '',
    poster_sync_error TEXT NOT NULL DEFAULT '',
    iiko_order_id TEXT NOT NULL DEFAULT '',
    iiko_correlation_id TEXT NOT NULL DEFAULT '',
    iiko_sync_status TEXT NOT NULL DEFAULT '',
    iiko_sync_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER,
    title TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    quantity INTEGER NOT NULL DEFAULT 1,
    total INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    bonus_balance INTEGER NOT NULL DEFAULT 0,
    total_spent INTEGER NOT NULL DEFAULT 0,
    total_orders INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS customer_addresses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    address_line TEXT NOT NULL DEFAULT '',
    entrance TEXT NOT NULL DEFAULT '',
    floor TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL DEFAULT '',
    latitude REAL,
    longitude REAL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS customer_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS customer_otp_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_token TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL,
    phone TEXT NOT NULL,
    code TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    is_used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bonus_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    order_id INTEGER,
    amount INTEGER NOT NULL,
    transaction_type TEXT NOT NULL DEFAULT 'earned',
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS branches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    latitude REAL,
    longitude REAL,
    delivery_radius_km REAL NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    iiko_api_key TEXT NOT NULL DEFAULT '',
    iiko_organization_id TEXT NOT NULL DEFAULT '',
    iiko_terminal_group_id TEXT NOT NULL DEFAULT '',
    iiko_order_type_id TEXT NOT NULL DEFAULT '',
    iiko_payment_type_id TEXT NOT NULL DEFAULT '',
    iiko_payment_type_kind TEXT NOT NULL DEFAULT 'Card',
    iiko_check_status TEXT NOT NULL DEFAULT '',
    iiko_check_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS modifier_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    iiko_group_id TEXT NOT NULL DEFAULT '',
    name_ru TEXT NOT NULL,
    name_uz TEXT NOT NULL,
    min_qty INTEGER NOT NULL DEFAULT 0,
    max_qty INTEGER NOT NULL DEFAULT 1,
    free_qty INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS modifier_options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    iiko_id TEXT NOT NULL DEFAULT '',
    name_ru TEXT NOT NULL,
    name_uz TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    max_qty INTEGER NOT NULL DEFAULT 1,
    default_qty INTEGER NOT NULL DEFAULT 0,
    size_prices TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (group_id) REFERENCES modifier_groups(id) ON DELETE CASCADE
  );
`;

const createIndexes = `
  CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories(sort_order, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_products_poster_id ON products(poster_id);
  CREATE INDEX IF NOT EXISTS idx_categories_poster_id ON categories(poster_id);
  CREATE INDEX IF NOT EXISTS idx_products_iiko_id ON products(iiko_id);
  CREATE INDEX IF NOT EXISTS idx_categories_iiko_id ON categories(iiko_id);
  CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
  CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);
  CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
  CREATE INDEX IF NOT EXISTS idx_customers_created_at ON customers(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id ON customer_addresses(customer_id, is_default DESC, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_customer_sessions_customer_id ON customer_sessions(customer_id, is_active, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_customer_otp_phone ON customer_otp_requests(phone, purpose, is_used, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_bonus_transactions_customer ON bonus_transactions(customer_id, created_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_bonus_transactions_order_type ON bonus_transactions(order_id, transaction_type);
  CREATE INDEX IF NOT EXISTS idx_products_popular
  ON products(is_popular DESC, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_orders_branch ON orders(branch_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_modifier_groups_product ON modifier_groups(product_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_modifier_options_group ON modifier_options(group_id, sort_order);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_products_iiko_id_upsert
  ON products(iiko_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_iiko_id_upsert
  ON categories(iiko_id);
`;

// Version 0 includes both empty databases and installations without version tracking.
function migrateToV1(db: Database.Database) {
  db.exec(createTables);

  function ensureColumn(table: string, column: string, definition: string) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (columns.some((item) => item.name === column)) return false;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    return true;
  }

  ensureColumn("settings", "splash_image_url", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "delivery_zone_enabled", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("settings", "delivery_center_lat", "REAL NOT NULL DEFAULT 41.3111");
  ensureColumn("settings", "delivery_center_lng", "REAL NOT NULL DEFAULT 69.2797");
  ensureColumn("settings", "delivery_radius_km", "REAL NOT NULL DEFAULT 10");
  ensureColumn("settings", "bonus_enabled", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("banners", "use_target_image", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("settings", "splash_title_ru", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "splash_title_uz", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "splash_subtitle_ru", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "splash_subtitle_uz", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "splash_show_once", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("settings", "catalog_mode", "TEXT NOT NULL DEFAULT 'real'");
  ensureColumn("settings", "plum_base_url", "TEXT NOT NULL DEFAULT 'https://pay.myuzcard.uz'");
  ensureColumn("settings", "plum_username", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "plum_password", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "eskiz_enabled", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("settings", "eskiz_email", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "eskiz_password", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "eskiz_from", "TEXT NOT NULL DEFAULT '4546'");
  ensureColumn("settings", "eskiz_callback_url", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "eskiz_notify_on_register", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("settings", "eskiz_notify_on_order_created", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("settings", "eskiz_notify_on_order_status", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("settings", "eskiz_token", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "eskiz_token_expires_at", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "cashier_username", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("settings", "cashier_password", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("banners", "banner_type", "TEXT NOT NULL DEFAULT 'image'");
  ensureColumn("banners", "target_product_id", "INTEGER");
  ensureColumn("banners", "target_category_id", "INTEGER");
  ensureColumn("banners", "target_product_ids", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "payment_method", "TEXT NOT NULL DEFAULT 'cash'");
  ensureColumn("orders", "payment_provider", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "payment_status", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "payment_transaction_id", "INTEGER");
  ensureColumn("orders", "payment_session", "INTEGER");
  ensureColumn("orders", "payment_card_mask", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "bonus_earned", "INTEGER NOT NULL DEFAULT 0");
  const addedBonusAppliedColumn = ensureColumn(
    "orders",
    "bonus_applied",
    "INTEGER NOT NULL DEFAULT 0",
  );
  if (addedBonusAppliedColumn) {
    db.prepare("UPDATE orders SET bonus_applied = 1 WHERE bonus_earned > 0").run();
  }
  ensureColumn("orders", "accepted_at", "TEXT");
  ensureColumn("orders", "on_way_at", "TEXT");
  ensureColumn("orders", "delivered_at", "TEXT");
  ensureColumn("orders", "canceled_at", "TEXT");
  ensureColumn("orders", "cancel_reason", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "poster_incoming_order_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "poster_transaction_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "poster_sync_status", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "poster_sync_error", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "iiko_order_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "iiko_correlation_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "iiko_sync_status", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "iiko_sync_error", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("products", "iiko_id", "TEXT");
  ensureColumn("products", "synced_from_iiko", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("products", "is_popular", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("categories", "iiko_id", "TEXT");
  ensureColumn("categories", "synced_from_iiko", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("iiko_settings", "app_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("iiko_settings", "client_secret", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("poster_settings", "auto_sync_enabled", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(
    "poster_settings",
    "auto_sync_interval_minutes",
    "INTEGER NOT NULL DEFAULT 30"
  );
  ensureColumn("poster_settings", "webhook_secret", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("poster_settings", "send_orders_to_poster", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("poster_settings", "order_spot_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("customers", "password_hash", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("portion_options", "iiko_size_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("order_items", "options_json", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "branch_id", "INTEGER");
  ensureColumn("orders", "order_type", "TEXT NOT NULL DEFAULT 'delivery'");
  ensureColumn("orders", "iiko_status", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("iiko_settings", "webhook_token", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("iiko_settings", "last_status_poll_at", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("modifier_options", "size_prices", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("orders", "branch_name", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("branches", "payme_url", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("branches", "click_url", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("branches", "open_time", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("branches", "close_time", "TEXT NOT NULL DEFAULT ''");

  db.exec(createIndexes);

  // Keep the old demo-catalog cleanup in the one-time upgrade, not every startup.
  db.prepare("DELETE FROM products WHERE poster_id = 'demo-product'").run();
  db.prepare("DELETE FROM categories WHERE poster_id = 'demo-category'").run();
  db.prepare("UPDATE settings SET catalog_mode = 'real' WHERE catalog_mode = 'demo'").run();

  const now = nowIso();
  db.prepare(`
    INSERT INTO settings (
      id, cafe_name, phone, address, work_hours, delivery_fee, min_order, currency,
      bonus_percent, bonus_redeem_amount, card_payment_enabled, cash_payment_enabled,
      card_payment_text, payme_qr_image_url, click_qr_image_url, support_phone,
      instagram, telegram, splash_image_url, splash_title_ru, splash_title_uz,
      splash_subtitle_ru, splash_subtitle_uz, splash_show_once, catalog_mode, mobile_api_key,
      plum_base_url, plum_username, plum_password, eskiz_enabled, eskiz_email, eskiz_password,
      eskiz_from, eskiz_callback_url, eskiz_notify_on_register, eskiz_notify_on_order_created,
      eskiz_notify_on_order_status, eskiz_token, eskiz_token_expires_at,
      cashier_username, cashier_password, updated_at
    )
    VALUES (1, 'Uzbur', '', '', '', 0, 0, 'сум', 0, 0, 1, 1, '', '', '', '', '', '', ?, '', '', '', '', 1, 'real', '', 'https://pay.myuzcard.uz', '', '', 0, '', '', '4546', '', 1, 1, 1, '', '', '', '', ?)
    ON CONFLICT(id) DO NOTHING
  `).run(
    "https://storage.googleapis.com/uxpilot-auth.appspot.com/ae7200cc90-a1e0c325e866593778d7.png",
    now,
  );

  db.prepare(`
    INSERT INTO poster_settings (
      id, account_name, access_token, username, password, use_token,
      import_categories, import_products, import_images, is_connected,
      last_sync_status, last_sync_error, send_orders_to_poster, order_spot_id, updated_at
    )
    VALUES (1, '', '', '', '', 1, 1, 1, 1, 0, '', '', 0, '', ?)
    ON CONFLICT(id) DO NOTHING
  `).run(now);

  db.prepare(`
    INSERT INTO iiko_settings (id, updated_at)
    VALUES (1, ?)
    ON CONFLICT(id) DO NOTHING
  `).run(now);
}

function migrateToV2(db: Database.Database) {
  const row = db.prepare("SELECT cashier_username, cashier_password FROM settings WHERE id = 1")
    .get() as { cashier_username: string; cashier_password: string };
  const password = row.cashier_password.trim();
  // Never turn the old built-in password into an active credential.
  const keep = row.cashier_username.trim() && password && password !== "kassa123";
  db.exec("ALTER TABLE settings ADD COLUMN cashier_password_hash TEXT NOT NULL DEFAULT ''");
  db.prepare("UPDATE settings SET cashier_username = ?, cashier_password_hash = ? WHERE id = 1")
    .run(keep ? row.cashier_username.trim() : "", keep ? hashPassword(password) : "");
  db.exec("ALTER TABLE settings DROP COLUMN cashier_password");
  // Legacy codes were stored in plain text. A new SMS challenge is required.
  db.exec("UPDATE customer_otp_requests SET code = '', payload_json = '{}', is_used = 1");
}

function migrateToV3(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS order_number_counter (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      stamp TEXT NOT NULL,
      suffix INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cash_checkouts (
      request_id TEXT PRIMARY KEY,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL,
      response TEXT
    );
    CREATE TABLE IF NOT EXISTS cash_receipts (
      order_id INTEGER PRIMARY KEY REFERENCES orders(id),
      amount INTEGER NOT NULL,
      received_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS product_overrides (
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      field TEXT NOT NULL,
      PRIMARY KEY (product_id, field)
    );
    INSERT OR IGNORE INTO product_overrides(product_id, field)
      SELECT product_id, 'images' FROM product_images
      WHERE url LIKE '/uploads/%' AND product_id IN (SELECT id FROM products);
    CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(customer_phone);
    UPDATE orders SET status = 'canceled' WHERE status = 'cancelled';
    UPDATE customers SET (total_orders, total_spent) = (
      SELECT COUNT(*), COALESCE(SUM(o.total), 0)
      FROM orders o WHERE o.customer_phone = customers.phone AND ${COUNTED_ORDER}
    ) WHERE phone <> '' AND EXISTS (
      SELECT 1 FROM orders o WHERE o.customer_phone = customers.phone AND o.status = 'canceled'
    );
  `);
}

// is_active remains the effective visibility for old readers. Only imports
// change source_active, only an operator can remove admin_hidden.
function migrateToV4(db: Database.Database) {
  for (const table of ["categories", "products"]) {
    const columns = new Set((db.pragma(`table_info(${table})`) as {name: string}[]).map(row => row.name));
    if (!columns.has("is_active")) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1`);
    }
    if (!columns.has("admin_hidden")) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN admin_hidden INTEGER NOT NULL DEFAULT 0;
        UPDATE ${table} SET admin_hidden = 1 WHERE is_active = 0`);
    }
    if (!columns.has("source_active")) {
      // v3 did not record who hid the row. Never publish an inactive POS
      // row until the operator permits it AND the source confirms availability.
      db.exec(`ALTER TABLE ${table} ADD COLUMN source_active INTEGER NOT NULL DEFAULT 1;
        UPDATE ${table} SET source_active = 0
        WHERE is_active = 0 AND (NULLIF(poster_id, '') IS NOT NULL OR NULLIF(iiko_id, '') IS NOT NULL)`);
    }
  }
}
