import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";

import { tempDatabase, withServer } from "./server.mjs";

test("empty SQLite initializes once and preserves settings across restarts", async (t) => {
  const file = tempDatabase(t);
  await withServer(file, async (get) => {
    const catalog = await get("catalog");
    assert.deepEqual(catalog.products, []);
    assert.equal(catalog.settings.cafe_name, "Uzbur");
  });
  const db = new Database(file, { fileMustExist: true });
  t.after(() => db.close());
  assert.equal(db.pragma("user_version", { simple: true }), 7);
  assert.ok(db.pragma("table_info(modifier_options)").some(c => c.name === "size_prices"));
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  db.exec("UPDATE settings SET cafe_name = 'Restart test' WHERE id = 1");
  const version = db.pragma("schema_version", { simple: true });
  await withServer(file, async (get) => {
    assert.equal((await get("settings")).item.cafe_name, "Restart test");
  });
  assert.equal(db.pragma("schema_version", { simple: true }), version);
});

test("v6 adds modifier rules without overwriting existing selections", async t => {
  const file = tempDatabase(t);
  await withServer(file, get => get("settings"));
  const db = new Database(file);
  t.after(() => db.close());
  db.exec(`
    ALTER TABLE modifier_groups DROP COLUMN manual_rules;
    ALTER TABLE modifier_groups DROP COLUMN is_hidden;
    INSERT INTO products (id, title_ru, title_uz, price, created_at, updated_at)
      VALUES (1, 'Пицца', 'Pitsa', 100, '2026-01-01', '2026-01-01');
    INSERT INTO modifier_groups (id, product_id, name_ru, name_uz) VALUES (1, 1, 'Упаковка', 'Qadoq');
    INSERT INTO modifier_options (id, group_id, name_ru, name_uz, auto_triggers)
      VALUES (1, 1, 'Коробка', 'Quti', '["always"]');
    PRAGMA user_version = 6;
  `);
  await withServer(file, get => get("settings"));
  assert.equal(db.pragma("user_version", { simple: true }), 7);
  assert.ok(db.pragma("table_info(modifier_groups)").some(c => c.name === "manual_rules"));
  assert.ok(db.pragma("table_info(modifier_groups)").some(c => c.name === "is_hidden"));
  assert.equal(db.prepare("SELECT auto_triggers FROM modifier_options WHERE id = 1").pluck().get(), '["always"]');
});

test("legacy columns are added before indexes without losing old rows", async (t) => {
  const file = tempDatabase(t);
  const db = new Database(file);
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, poster_id TEXT, sort_order INTEGER, created_at TEXT);
    CREATE TABLE products (id INTEGER PRIMARY KEY, poster_id TEXT, category_id INTEGER, created_at TEXT);
    CREATE TABLE modifier_options (id INTEGER PRIMARY KEY, group_id INTEGER, sort_order INTEGER);
    INSERT INTO modifier_options VALUES (8, 1, 0);
    INSERT INTO products VALUES (3, 'existing', NULL, '2025-01-01');
  `);
  await withServer(file, get => get("settings"));
  assert.equal(db.prepare("SELECT size_prices FROM modifier_options WHERE id = 8").pluck().get(), "");
  assert.equal(db.prepare("SELECT poster_id FROM products WHERE id = 3").pluck().get(), "existing");
  for (const table of ["products", "categories"]) {
    assert.ok(db.pragma(`index_list(${table})`).some(i => i.name === `idx_${table}_iiko_id_upsert` && i.unique));
  }
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
});

test("catalog and settings expose only public fields, including after schema additions", async (t) => {
  const file = tempDatabase(t);
  await withServer(file, async (get) => {
    await get("settings");
    const db = new Database(file);
    try {
      db.exec(`
        ALTER TABLE settings ADD COLUMN future_private TEXT DEFAULT 'private-marker';
        UPDATE settings SET cashier_password_hash = 'private-marker', plum_password = 'private-marker',
          eskiz_token = 'private-marker', mobile_api_key = 'integration-only',
          payme_qr_image_url = '/uploads/qr.png', bonus_percent = 5;
      `);
    } finally {
      db.close();
    }
    const catalog = await get("catalog");
    const { item } = await get("settings");
    const fields = `id cafe_name phone address work_hours delivery_zone_enabled delivery_center_lat
      delivery_center_lng delivery_radius_km delivery_fee min_order currency bonus_enabled bonus_percent
      bonus_redeem_amount card_payment_enabled cash_payment_enabled card_payment_text payme_qr_image_url
      click_qr_image_url support_phone instagram telegram splash_image_url splash_title_ru splash_title_uz
      splash_subtitle_ru splash_subtitle_uz splash_show_once catalog_mode updated_at`.split(/\s+/);
    assert.deepEqual(Object.keys(catalog.settings).sort(), fields.sort());
    assert.deepEqual(Object.keys(item).sort(), [...fields, "card_payment_methods"].sort());
    assert.doesNotMatch(JSON.stringify([catalog, item]), /private-marker|integration-only/);
    assert.equal(catalog.settings.bonus_percent, 5);
    assert.match(catalog.settings.payme_qr_image_url, /^http:\/\/127\.0\.0\.1:\d+\/uploads\/qr.png$/);
    assert.equal(item.card_payment_methods[0].image_url, catalog.settings.payme_qr_image_url);
  });
});

test("cash orders expose payment and sync status without private details", async (t) => {
  const file = tempDatabase(t);
  await withServer(file, async (request) => {
    await request("catalog");
    const db = new Database(file);
    try {
      db.exec(`
        INSERT INTO products (title_ru, title_uz, price, stock, created_at, updated_at)
        VALUES ('Test', 'Sinov', 25000, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);
    } finally {
      db.close();
    }
    const { order, posterSync, iikoSync } = await request("orders", {
      items: [{ productId: 1, quantity: 2 }],
      address: { addressLine: "Test" },
      payment: { method: "cash" },
    });
    assert.equal(order.total, 50000);
    assert.equal(order.payment.method, "cash");
    assert.ok(!("cardNumber" in order.payment) && !("session" in order.payment));
    assert.deepEqual(posterSync, { ok: true, status: "skipped" });
    assert.deepEqual(iikoSync, { ok: true, status: "skipped" });
  });
});
