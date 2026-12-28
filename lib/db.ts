import "server-only";

import Database from "better-sqlite3";
import crypto from "node:crypto";
import { getDatabasePath } from "./storage";

const dbPath = getDatabasePath();
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

function ensureColumn(table: string, column: string, definition: string) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  const exists = columns.some((item) => item.name === column);
  if (!exists) {
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !error.message.toLowerCase().includes("duplicate column name")
      ) {
        throw error;
      }
    }
    return true;
  }
  return false;
}

db.exec(`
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
    cashier_username TEXT NOT NULL DEFAULT 'uzburkassa',
    cashier_password TEXT NOT NULL DEFAULT 'kassa123',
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
`);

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
ensureColumn("settings", "cashier_username", "TEXT NOT NULL DEFAULT 'uzburkassa'");
ensureColumn("settings", "cashier_password", "TEXT NOT NULL DEFAULT 'kassa123'");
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
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_products_popular
  ON products(is_popular DESC, created_at DESC);
`);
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

db.exec(`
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
  CREATE INDEX IF NOT EXISTS idx_orders_branch ON orders(branch_id, created_at DESC);
`);
ensureColumn("branches", "payme_url", "TEXT NOT NULL DEFAULT ''");
ensureColumn("branches", "click_url", "TEXT NOT NULL DEFAULT ''");
ensureColumn("branches", "open_time", "TEXT NOT NULL DEFAULT ''");
ensureColumn("branches", "close_time", "TEXT NOT NULL DEFAULT ''");

db.exec(`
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
  CREATE INDEX IF NOT EXISTS idx_modifier_groups_product ON modifier_groups(product_id, sort_order);

  CREATE TABLE IF NOT EXISTS modifier_options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    iiko_id TEXT NOT NULL DEFAULT '',
    name_ru TEXT NOT NULL,
    name_uz TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    max_qty INTEGER NOT NULL DEFAULT 1,
    default_qty INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (group_id) REFERENCES modifier_groups(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_modifier_options_group ON modifier_options(group_id, sort_order);
`);
// Правила группы заданы вручную в админке — синхронизация iiko их не перезаписывает.
ensureColumn("modifier_groups", "manual_rules", "INTEGER NOT NULL DEFAULT 0");
// Скрытая группа: покупатель её не видит, опции добавляются только автоматически (например, коробки).
ensureColumn("modifier_groups", "is_hidden", "INTEGER NOT NULL DEFAULT 0");
// Когда опция добавляется автоматически: JSON ["always" | "o:<id опции>" | "p:<id размера>"].
ensureColumn("modifier_options", "auto_triggers", "TEXT NOT NULL DEFAULT ''");

const now = new Date().toISOString();

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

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
  VALUES (1, 'Uzbur', '', '', '', 0, 0, 'сум', 0, 0, 1, 1, '', '', '', '', '', '', ?, '', '', '', '', 1, 'real', '', 'https://pay.myuzcard.uz', '', '', 0, '', '', '4546', '', 1, 1, 1, '', '', 'uzburkassa', 'kassa123', ?)
  ON CONFLICT(id) DO NOTHING
`).run(
  "https://storage.googleapis.com/uxpilot-auth.appspot.com/ae7200cc90-a1e0c325e866593778d7.png",
  now,
);

db.prepare("DELETE FROM products WHERE poster_id = 'demo-product'").run();
db.prepare("DELETE FROM categories WHERE poster_id = 'demo-category'").run();
db.prepare("UPDATE settings SET catalog_mode = 'real' WHERE catalog_mode = 'demo'").run();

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

db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_products_iiko_id_upsert
  ON products(iiko_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_iiko_id_upsert
  ON categories(iiko_id);
`);

export function getDb() {
  return db;
}

export function nowIso() {
  return new Date().toISOString();
}
