import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import Database from "better-sqlite3";

import { tempDatabase, withServer } from "./server.mjs";

const secret = () => randomBytes(32).toString("hex");
const admin = { username: "test-admin", password: secret() };
const cashier = { username: "test-cashier", password: secret() };
const env = {
  AUTH_SECRET: secret(),
  ADMIN_USER: admin.username, ADMIN_PASS: admin.password,
  CASHIER_USER: cashier.username, CASHIER_PASS: cashier.password,
};
const mobile = { "x-api-key": "integration-only" };

async function login(api, account, role = "admin") {
  const path = role === "admin" ? "auth/login" : "auth/cashier-login";
  const res = await api(path, { body: account });
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie");
  assert.ok(cookie.includes("HttpOnly") && cookie.includes("Secure") && cookie.includes("SameSite=lax"));
  return { cookie: cookie.split(";")[0] };
}

test("unset credentials, signing key and public key fail closed", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (_, api) => {
    assert.equal((await api("auth/login", { body: admin })).status, 503);
    assert.equal((await api("auth/cashier-login", { body: cashier })).status, 503);
    assert.equal((await api("public/catalog")).status, 503);
  }, { AUTH_SECRET: secret(), MOBILE_API_KEY: "" });
  await withServer(file, async (_, api) => {
    assert.equal((await api("auth/login", { body: admin })).status, 503);
    assert.equal((await api("public/catalog")).status, 401);
  }, { ...env, AUTH_SECRET: "" });
});

test("admin and cashier sessions only authorize their own APIs", async t => {
  await withServer(tempDatabase(t), async (_, api) => {
    const staff = await login(api, admin);
    const till = await login(api, cashier, "cashier");
    for (const path of ["settings", "customers", "poster/settings", "iiko/settings"]) {
      assert.equal((await api(path)).status, 401);
      assert.equal((await api(path, { headers: till })).status, 401);
      assert.equal((await api(path, { headers: staff })).status, 200);
    }
    assert.equal((await api("cashier/orders", { headers: staff })).status, 401);
    assert.equal((await api("cashier/orders", { headers: till })).status, 200);
    assert.equal((await api("settings", {
      method: "PUT", headers: till, body: { cafeName: "Unchanged" },
    })).status, 401);
    assert.equal((await api("cashier/orders/1", {
      method: "PUT", headers: staff, body: { status: "accepted" },
    })).status, 401);
  }, env);
});

test("login rate limit is independent of the other role", async t => {
  await withServer(tempDatabase(t), async (_, api) => {
    for (let i = 0; i < 10; i++) {
      assert.equal((await api("auth/login", { body: admin })).status, 200);
    }
    assert.equal((await api("auth/login", { body: admin })).status, 429);
    await login(api, cashier, "cashier");
  }, env);
});

test("cashier rotation revokes existing sessions and empty secret fields preserve saved values", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (_, api) => {
    const headers = await login(api, admin);
    const old = await login(api, cashier, "cashier");
    const updated = { username: "db-cashier", password: secret() };
    const marker = secret();
    const save = async (path, body) => {
      assert.equal((await api(path, { headers, method: "PUT", body })).status, 200);
      const res = await api(path, { headers });
      assert.equal(res.status, 200);
      const { item } = await res.json();
      assert.ok(!JSON.stringify(item).includes(marker));
      for (const key of ["cashier_password", "cashier_password_hash", "mobile_api_key", "plum_password",
        "eskiz_password", "eskiz_token", "access_token", "webhook_secret", "password",
        "api_login", "client_secret", "webhook_token"]) {
        assert.ok(!(key in item), key);
      }
    };
    await save("settings", {
      cafeName: "Test", cashierUsername: updated.username, cashierPassword: updated.password,
      mobileApiKey: marker, plumPassword: marker, eskizPassword: marker,
    });
    assert.equal((await api("cashier/orders", { headers: old })).status, 401);
    const current = await login(api, updated, "cashier");
    await save("settings", { cafeName: "Edited", cashierPassword: "", mobileApiKey: "" });
    assert.equal((await api("cashier/orders", { headers: current })).status, 200);
    await save("poster/settings", { accessToken: marker, password: marker, webhookSecret: marker });
    await save("poster/settings", { accessToken: "" });
    await save("iiko/settings", { clientSecret: marker, apiKey: marker });
    await save("iiko/settings", { apiKey: "" });
    for (const [path, body] of [
      ["settings", { cafeName: "Test", plumBaseUrl: "https://test.invalid" }],
      ["iiko/settings", { baseUrl: "https://test.invalid" }],
      ["poster/settings", { accountName: "other-test" }],
    ]) {
      assert.equal((await api(path, { headers, body, method: "PUT" })).status, 400);
    }
    const db = new Database(file, { readonly: true });
    try {
      const row = db.prepare("SELECT * FROM settings").get();
      assert.ok(!("cashier_password" in row));
      assert.ok(row.cashier_password_hash && row.cashier_password_hash !== updated.password);
      assert.ok([row.mobile_api_key, row.eskiz_password, row.plum_password,
        ...db.prepare("SELECT access_token, password, webhook_secret FROM poster_settings").raw().get(),
        ...db.prepare("SELECT api_login, client_secret FROM iiko_settings").raw().get(),
      ].every(value => value === marker));
    } finally {
      db.close();
    }
  }, env);
});

test("v1 migration preserves custom cashier login and disables the legacy default", async t => {
  for (const password of [secret(), "kassa123"]) {
    const file = tempDatabase(t);
    await withServer(file, get => get("settings"));
    const db = new Database(file);
    try {
      db.exec(`ALTER TABLE settings DROP COLUMN cashier_password_hash;
        ALTER TABLE settings ADD COLUMN cashier_password TEXT NOT NULL DEFAULT '';
        PRAGMA user_version = 1;`);
      db.prepare("UPDATE settings SET cashier_username = ?, cashier_password = ?").run("legacy", password);
    } finally {
      db.close();
    }
    await withServer(file, async (get, api) => {
      await get("settings");
      if (password === "kassa123") {
        assert.equal((await api("auth/cashier-login", { body: cashier })).status, 503);
      } else {
        await login(api, { username: "legacy", password }, "cashier");
      }
    }, { AUTH_SECRET: secret() });
  }
});

const registration = { phone: "+00000000000", fullName: "Test customer", password: secret() };

async function enableLocalSms(api) {
  const headers = await login(api, admin);
  const res = await api("settings", {
    method: "PUT", headers,
    body: { cafeName: "Test", eskizEmail: "test@example.invalid", eskizPassword: secret(), eskizEnabled: true },
  });
  assert.equal(res.status, 200);
  return headers;
}

test("registration uses the verified phone and original profile once, and sessions expire", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (request, api, messages) => {
    const staff = await enableLocalSms(api);
    const { requestToken } = await request("auth/register", registration);
    assert.ok(requestToken);
    const { phone, otp } = messages.at(-1);
    assert.equal(phone, registration.phone.slice(1));
    const db = new Database(file);
    try {
      const stored = db.prepare("SELECT code FROM customer_otp_requests").pluck().get();
      assert.ok(stored && stored !== otp);
      const confirm = body => api("public/auth/register", { body, headers: mobile });
      const proof = { requestToken, otp, phone: registration.phone };
      const mismatch = await confirm({ ...proof, phone: "+00000000001" });
      assert.equal(mismatch.status, 400);
      assert.equal(db.prepare("SELECT count(*) FROM customers").pluck().get(), 0);
      const { token, account } = await request("auth/register", {
        ...proof, fullName: "Not the registered name", password: secret(),
      });
      assert.equal(account.customer.phone, registration.phone);
      assert.equal(account.customer.fullName, registration.fullName);
      assert.equal((await confirm(proof)).status, 400);
      assert.equal(db.prepare("SELECT count(*) FROM customer_sessions").pluck().get(), 1);
      const headers = { ...mobile, authorization: "Bearer " + token };
      assert.equal((await api("public/account", { headers })).status, 200);
      assert.ok((await request("auth/login", registration)).token);
      const { items } = await (await api("customers", { headers: staff })).json();
      assert.equal(items.length, 1);
      assert.ok(!("password_hash" in items[0]));
      db.exec("UPDATE customer_sessions SET created_at = '2000-01-01T00:00:00.000Z'");
      assert.equal((await api("public/account", { headers })).status, 401);
    } finally {
      db.close();
    }
  }, env);
});

test("unsent and expired registration challenges cannot create accounts", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (request, api, messages) => {
    const confirm = body => api("public/auth/register", { body, headers: mobile });
    assert.equal((await confirm(registration)).status, 400);
    const db = new Database(file);
    try {
      assert.equal(db.prepare("SELECT count(*) FROM customer_otp_requests WHERE is_used = 0").pluck().get(), 0);
      await enableLocalSms(api);
      const { requestToken } = await request("auth/register", registration);
      db.exec("UPDATE customer_otp_requests SET expires_at = '2000-01-01T00:00:00.000Z'");
      const expired = await confirm({ phone: registration.phone, requestToken, otp: messages.at(-1).otp });
      assert.equal(expired.status, 400);
      assert.equal(db.prepare("SELECT count(*) FROM customers").pluck().get(), 0);
    } finally {
      db.close();
    }
  }, env);
});

test("a guest order cannot reactivate a disabled customer or rename their account", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (request, api) => {
    const headers = await login(api, admin);
    assert.equal((await api("customers", {
      headers, body: { phone: registration.phone, fullName: registration.fullName, isActive: false },
    })).status, 200);
    const product = await api("products", {
      headers, body: { titleRu: "Test", titleUz: "Sinov", price: 25000, stock: 5 },
    });
    const { id } = await product.json();
    await request("orders", {
      customerName: "Guest", customerPhone: registration.phone,
      items: [{ productId: id, quantity: 1 }], address: { addressLine: "Test" },
      payment: { method: "cash" },
    });
    const { items } = await (await api("customers", { headers })).json();
    assert.equal(items[0].full_name, registration.fullName);
    assert.equal(items[0].is_active, 0);
    assert.equal((await api("public/auth/register", { headers: mobile, body: registration })).status, 409);
  }, env);
});

test("cashier cancellation preserves history but removes the order from every sales metric", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (request, api, messages) => {
    const staff = await enableLocalSms(api);
    const till = await login(api, cashier, "cashier");
    const { requestToken } = await request("auth/register", registration);
    const { token } = await request("auth/register", {
      requestToken, phone: registration.phone, otp: messages.at(-1).otp,
    });
    const customer = { ...mobile, authorization: "Bearer " + token };
    const get = async (path, headers = staff) => {
      const res = await api(path, { headers });
      assert.equal(res.status, 200);
      return res.json();
    };
    const product = await api("products", {
      headers: staff, body: { titleRu: "A48", titleUz: "A48", price: 25000, stock: 12 },
    });
    assert.equal(product.status, 200);
    const { id: productId } = await product.json();
    const place = async quantity => (await request("orders", {
      customerName: registration.fullName, customerPhone: registration.phone,
      items: [{ productId, quantity }], address: { addressLine: "Test" },
      payment: { method: "cash" },
    })).order;
    const transition = async (id, status) => {
      const res = await api(`cashier/orders/${id}`, { headers: till, method: "PUT", body: { status } });
      assert.equal(res.status, 200);
    };
    const config = new Database(file);
    config.exec("UPDATE settings SET bonus_enabled=1, bonus_percent=5");
    config.close();
    const completed = await place(2);
    for (const status of ["accepted", "cooking", "ready", "delivered"]) {
      await transition(completed.id, status);
    }
    const receive = id => api(`cashier/orders/${id}`, {
      headers: till, method: "PUT", body: { action: "confirm_cash" },
    });
    const receiptDb = new Database(file);
    t.after(() => receiptDb.close());
    const payment = () => receiptDb.prepare("SELECT payment_status FROM orders WHERE id=?").pluck().get(completed.id);
    assert.equal(payment(), "pending");
    assert.equal((await receive(completed.id)).status, 200);
    assert.equal((await receive(completed.id)).status, 200);
    assert.equal(payment(), "paid");
    assert.deepEqual(receiptDb.prepare("SELECT order_id, amount FROM cash_receipts").all(),
      [{ order_id: completed.id, amount: 50000 }]);
    const rejected = await place(1);
    assert.equal((await receive(rejected.id)).status, 409);
    assert.equal((await get("stats")).today.revenue, 75000);
    await transition(rejected.id, "canceled");
    await transition(rejected.id, "canceled");

    assert.equal((await receive(rejected.id)).status, 409);
    const stats = await get("stats");
    for (const period of [stats.today, stats.week, stats.month]) {
      assert.deepEqual(period, { orders: 1, revenue: 50000, avgTicket: 50000 });
    }
    for (const products of [stats.topProducts, stats.lowProducts]) {
      assert.deepEqual(products, [{ title: "A48", quantity: 2, revenue: 50000 }]);
    }
    assert.deepEqual(stats.trend, [{ day: new Date(Date.parse(completed.createdAt) + 5 * 3600000).toISOString().slice(0, 10), orders: 1, revenue: 50000 }]);
    const [row] = (await get("customers")).items;
    assert.deepEqual([row.total_orders, row.total_spent, row.last_order_at], [1, 50000, completed.createdAt]);
    assert.equal((await get(`customers/${row.id}/orders`)).items.length, 2);
    const { account } = await get("public/account", customer);
    assert.deepEqual([account.customer.totalOrders, account.customer.totalSpent], [1, 50000]);
    assert.deepEqual(account.orders.map(o => o.status).sort(), ["canceled", "delivered"]);
    assert.equal(account.customer.bonusBalance, 2500);
    assert.deepEqual(account.bonusTransactions.map(x=>[x.externalId,x.amount]), [[completed.externalId,2500]]);
    assert.equal(account.orders.find(x=>x.id===rejected.externalId).bonusEarned, 0);
    assert.equal(account.orders.find(x=>x.id===completed.externalId).paymentStatus, "paid");
    const db = new Database(file, { readonly: true });
    t.after(() => db.close());
    assert.deepEqual(db.prepare("SELECT total_orders, total_spent FROM customers").get(),
      { total_orders: 1, total_spent: 50000 });
  }, env);
});

test("all-canceled history overrides stale totals without erasing imported customers", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (request, api, messages) => {
    const staff = await enableLocalSms(api);
    const { requestToken } = await request("auth/register", registration);
    const { token } = await request("auth/register", {
      requestToken, phone: registration.phone, otp: messages.at(-1).otp,
    });
    const db = new Database(file);
    t.after(() => db.close());
    db.exec("UPDATE customers SET total_orders = 2, total_spent = 50000");
    const now = new Date().toISOString();
    for (const status of ["canceled", "cancelled"]) {
      db.prepare(`INSERT INTO orders (customer_phone, status, total, created_at, updated_at)
        VALUES (?, ?, 25000, ?, ?)`).run(registration.phone, status, now, now);
    }
    assert.equal((await api("customers", { headers: staff, body: {
      fullName: "Imported", phone: "+00000000001", totalOrders: 3, totalSpent: 90000,
    } })).status, 200);
    const { items } = await (await api("customers", { headers: staff })).json();
    const row = items.find(c => c.phone === registration.phone);
    const imported = items.find(c => c.full_name === "Imported");
    assert.deepEqual([row.total_orders, row.total_spent, row.last_order_at], [0, 0, null]);
    assert.deepEqual([imported.total_orders, imported.total_spent], [3, 90000]);
    const { account } = await (await api("public/account", {
      headers: { ...mobile, authorization: "Bearer " + token },
    })).json();
    assert.deepEqual([account.customer.totalOrders, account.customer.totalSpent], [0, 0]);
    assert.equal(account.orders.length, 2);
    const stats = await (await api("stats", { headers: staff })).json();
    assert.deepEqual(stats.today, { orders: 0, revenue: 0, avgTicket: 0 });
    assert.deepEqual(stats.trend, []);
  }, env);
});

test("Tashkent midnight, historical cancellation, and distinct payment actions", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    const till = await login(api, cashier, "cashier");
    await get("catalog");
    const db = new Database(file);
    t.after(() => db.close());
    const day = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
    const midnight = Date.parse(day + "T00:00:00+05:00");
    const insert = db.prepare(`INSERT INTO orders (total,created_at,updated_at,status,payment_method,payment_status)
      VALUES (?, ?, CURRENT_TIMESTAMP, ?, 'card','confirmed')`);
    for (const [ms, amount, status] of [[-1,100,"delivered"], [0,200,"delivered"],
      [1,300,"cancelled"], [2,400,"canceled"], [86400000,500,"new"]]) {
      insert.run(amount, new Date(midnight + ms).toISOString(), status);
    }
    const stats = await (await api("stats", { headers })).json();
    assert.deepEqual(stats.today, { orders: 1, revenue: 200, avgTicket: 200 });
    assert.equal(stats.week.revenue, 300);
    assert.deepEqual(stats.trend.at(-1), { day, orders: 1, revenue: 200 });
    const res = await api("cashier/orders/2", { headers: till, method: "PUT", body: { action: "confirm_cash" } });
    assert.equal(res.status, 409);
    assert.equal(db.prepare("SELECT payment_status FROM orders WHERE id=2").pluck().get(), "confirmed");
    assert.equal(db.prepare("SELECT COUNT(*) FROM cash_receipts").pluck().get(), 0);
  }, env);
});

test("catalog persists independent edits after restart and mock Poster sync", async t => {
  const file = tempDatabase(t);
  const fixture = { ...env, TEST_POSTER: JSON.stringify([{
    product_id: "p69", product_name: "Original", price: 19000, stock: 7,
    photo: "http://127.0.0.1:9/old.png", description: "updated by POS",
  }]) };
  let id;
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    await get("catalog");
    const db = new Database(file);
    db.exec(`UPDATE poster_settings SET account_name='fixture', access_token='dummy',
      import_categories=0, import_products=1, import_images=1`);
    db.close();
    assert.equal((await api("poster/sync", { headers, body: {} })).status, 200);
    const product = (await get("catalog")).products[0];
    id = product.id;
    const save = (title, images) => api("products/" + id, { method: "PUT", headers, body: {
      titleRu: product.title_ru, titleUz: title, descriptionTextRu: "updated by POS",
      price: 19000, stock: 7, images,
    } });
    assert.equal((await save("First", product.images)).status, 200);
    assert.equal((await get("catalog")).products[0].title_uz, "First");
    assert.equal((await save("First", ["/uploads/blue.png"])).status, 200);
    assert.equal((await save("Final", ["/uploads/blue.png"])).status, 200);
    assert.equal((await save("", [])).status, 400);
    assert.equal((await api("products/"+id, { method:"PUT", headers, body: {
      updatedAt:product.updated_at, titleRu:"Original", titleUz:"Stale", images:product.images,
    } })).status,409);
    assert.equal((await get("catalog")).products[0].title_uz, "Final");
    await get("orders", {items: [{ productId: id, quantity: 1 }], address: {addressLine:"Local"}});
  }, fixture);
  const incoming = JSON.parse(fixture.TEST_POSTER);
  Object.assign(incoming[0], { product_name:"Provider changed", price:21000, stock:5, description:"POS next" });
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    assert.equal((await get("catalog")).products[0].title_uz, "Final");
    assert.equal((await api("poster/sync", { headers, body: {} })).status, 200);
    const [item] = (await get("catalog")).products;
    assert.equal(item.title_uz, "Final");
    assert.equal(item.title_ru, "Provider changed");
    assert.equal(item.description_text_ru, "POS next");
    assert.equal(item.price, 21000);
    assert.equal(item.stock, 5);
    assert.equal(new URL(item.images[0]).pathname, "/uploads/blue.png");
    const db = new Database(file);
    assert.deepEqual(db.prepare("SELECT price, title FROM order_items").get(), {price:19000,title:"Original"});
    db.close();
  }, { ...fixture, TEST_POSTER: JSON.stringify(incoming) });
});

test("accessories are opt-in catalog lines priced by the server, across fulfillment types", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    const create = async (path,body) => {
      const res = await api(path, { headers, body });
      assert.equal(res.status, 200);
      return (await res.json()).id;
    };
    const branchId = await create("branches", { name:"Test", address:"Local", isActive:true });
    for (const [ru, uz, price] of [["Burger","Burger",24000],["Приборы","Nabor",1000],["Салфетки","Salfetka",500]]) {
      await create("products", {titleRu:ru, titleUz:uz, price, stock:10});
    }
    for (const orderType of ["pickup","dine_in","delivery"]) {
      for (const quantity of [0,1,2]) {
        const items = [{ productId:1,quantity:1 }];
        if (quantity) items.push({ productId:2,quantity,price:0 },{ productId:3,quantity,price:0 });
        const {order} = await get("orders", {orderType,branchId,address:{addressLine:"Test"},items,
          payment:{method:"cash",status:"paid"}});
        assert.equal(order.items.length, quantity ? 3 : 1);
        assert.equal(order.subtotal,24000 + 1500 * quantity);
        assert.equal(order.total, order.subtotal + order.deliveryFee);
        assert.equal(order.payment.status, "pending");
      }
    }
  },env);
});

test("v2 migration and cash retry preserve the original sale and accessory lines", async t => {
  const file = tempDatabase(t);
  const headers = { "x-api-key": "integration-only", "Idempotency-Key": "ab".repeat(16) };
  const body = { payment: { method: "cash" }, address: {addressLine:"Local"},
    items: [{productId:1,quantity:2},{productId:2,quantity:2}] };
  await withServer(file, async (get, api) => {
    const staff = await login(api, admin);
    for (const [title,price] of [["Burger",24000],["Nabor salfetka",1000]]) {
      assert.equal((await api("products",{headers:staff,body:{titleRu:title,titleUz:title,price,stock:10}})).status,200);
    }
  },env);
  const db = new Database(file);
  db.exec("DROP TABLE order_number_counter; DROP TABLE cash_receipts; DROP TABLE product_overrides; DROP TABLE cash_checkouts; PRAGMA user_version=2");
  db.close();
  let first;
  await withServer(file, async (_, api) => {
    const send = () => api("public/orders", {headers,body});
    const responses = await Promise.all([send(),send()]);
    assert.ok(responses.every(r=>[200,409].includes(r.status)));
    first = await responses.find(r=>r.ok).json();
    assert.equal(first.order.subtotal,50000);
    assert.equal(first.order.items.length,2);
    assert.equal((await api("public/orders", {headers,body:{...body,items:body.items.slice(1)}})).status,409);
  },env);
  await withServer(file, async (_, api) => {
    assert.deepEqual(await (await api("public/orders",{headers,body})).json(),first);
    const check = new Database(file);
    assert.equal(check.prepare("SELECT COUNT(*) FROM orders").pluck().get(),1);
    assert.equal(check.prepare("SELECT COUNT(*) FROM order_items").pluck().get(),2);
    assert.equal(check.pragma("user_version",{simple:true}),6);
    check.close();
  },env);
});

test("mock iiko reimport preserves operator copy and image, including explicit removal", async t => {
  const file = tempDatabase(t);
  const fixture = (name, price) => ({ ...env, TEST_IIKO: JSON.stringify({ itemsGroups: [
    { id: "cat", name:"Food", items:[{ productId:"a69", name, description:"POS",
      sizePrices:[{sizeId:"s",price,buttonImageUrl:"http://127.0.0.1:9/red.png"}] }] }
  ] }) });
  await withServer(file, async (get, api) => {
    const headers = await login(api,admin);
    await get("catalog");
    const db = new Database(file);
    db.exec("UPDATE iiko_settings SET app_id='dummy', client_secret='dummy', api_login='dummy', organization_id='local', base_url='http://127.0.0.1:9',import_categories=1, import_products=1,import_images=1");
    db.close();
    assert.equal((await api("iiko/sync",{headers,body:{}})).status,200);
    const [product] = (await get("catalog")).products;
    assert.equal(product.title_uz,"Original");
    const edit = { titleRu:"Original",titleUz:"Local",descriptionTextRu:"POS",price:24000,images:["/uploads/blue.png"] };
    assert.equal((await api("products/"+product.id,{headers,method:"PUT",body:edit})).status,200);
  },fixture("Original",24000));
  await withServer(file, async (get, api) => {
    const headers = await login(api,admin);
    const sync = async () => {
      assert.equal((await api("iiko/sync",{headers,body:{}})).status,200);
      return (await get("catalog")).products[0];
    };
    const product = await sync();
    assert.deepEqual([product.title_uz, product.title_ru, product.price],["Local","Incoming",31000]);
    assert.equal(new URL(product.images[0]).pathname,"/uploads/blue.png");
    const edit = {titleRu:"Incoming",titleUz:"Local",price:31000,images:[]};
    assert.equal((await api("products/"+product.id,{headers,method:"PUT",body:edit})).status,200);
    assert.deepEqual((await sync()).images,[]);
  },fixture("Incoming",31000));
});

test("order history retains the chosen portion and optional accessory quantity for repeat", async t => {
  await withServer(tempDatabase(t),async (request,api,messages)=>{
    const headers=await enableLocalSms(api);
    const {requestToken}=await request("auth/register", registration);
    const {token}=await request("auth/register",{requestToken,phone:registration.phone,otp:messages.at(-1).otp});
    const added=await api("products",{headers,body:{
      titleRu:"Комбо", titleUz:"Combo", pricingMode:"portion", price:12000, stock:10,
      portionOptions:[{labelRu:"S",labelUz:"S",price:12000},{labelRu:"Большой",labelUz:"Katta",price:24000}],
      modifierGroups:[{nameRu:"Приборы",nameUz:"Nabor",minQty:0,maxQty:2,freeQty:0,
        options:[{nameRu:"Салфетка",nameUz:"Salfetka",price:500,maxQty:2,defaultQty:0}]}],
    }});
    assert.equal(added.status,200);
    const [sku]=(await request("catalog")).products;
    const portionId=sku.portionOptions[1].id;
    const modifiers=[{id:sku.modifierGroups[0].options[0].id,quantity:2}];
    const {order}=await request("orders",{customerPhone:registration.phone,customerName:registration.fullName,
      items:[{productId:sku.id,quantity:2,portionId,modifiers}],address:{addressLine:"Local"}});
    assert.equal(order.subtotal,50000);
    const {account}=await (await api("public/account",{headers:{...mobile,authorization:"Bearer "+token}})).json();
    const item=account.orders[0].items[0];
    assert.deepEqual([item.portionId,item.modifiers,item.quantity],[portionId,modifiers,2]);
    assert.equal(item.title, "Комбо (Большой, Салфетка ×2)");
    assert.equal(item.titleUz, "Combo (Katta, Salfetka ×2)");
    assert.equal((await api("products/" + sku.id, { headers, method: "DELETE" })).status, 200);
    const history = await (await api("public/account", {headers:{...mobile,authorization:"Bearer "+token}})).json();
    const original = history.account.orders[0].items[0];
    assert.equal(original.titleUz, item.titleUz);
    assert.equal(original.title, item.title);
  },env);
});

test("v2 stored totals are reconciled for cancellations only, without changing historical lines", async t => {
  const file = tempDatabase(t);
  await withServer(file, get => get("catalog"), env);
  const db = new Database(file);
  db.exec(`
    INSERT INTO customers(full_name,phone,total_spent,total_orders,created_at,updated_at) VALUES
      ('Legacy','fixture-A',75000,2,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
      ('Import','fixture-B',12000,5,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    INSERT INTO orders(customer_phone,total,status,created_at,updated_at) VALUES
      ('fixture-A',50000,'delivered',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
      ('fixture-A',25000,'cancelled',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    PRAGMA user_version=2;
  `);
  db.close();
  await withServer(file, async get => {
    await get("catalog");
    const check = new Database(file, { readonly:true });
    assert.deepEqual(check.prepare("SELECT total_orders,total_spent FROM customers ORDER BY id").raw().all(),
      [[1,50000],[5,12000]]);
    assert.deepEqual(check.prepare("SELECT status,total FROM orders ORDER BY id").raw().all(),
      [["delivered",50000],["canceled",25000]]);
    check.close();
  },env);
});

test("guest delivery checks minimum and radius locally, without a map provider", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (get,api)=>{
    const headers = await login(api,admin);
    const product = await api("products",{headers,body:{titleRu:"Test",titleUz:"Test",price:5000,stock:2}});
    const {id}=await product.json();
    const db=new Database(file);
    db.exec(`UPDATE settings SET delivery_zone_enabled=1, delivery_radius_km=5,
      delivery_center_lat=10,delivery_center_lng=10,delivery_fee=4000,min_order=10000`);
    db.close();
    const place = (quantity,latitude) => api("public/orders",{headers:mobile,body:{
      address:{latitude,longitude:10,addressLine:"Local"},items:[{productId:id,quantity}]}});
    assert.equal((await place(1,10)).status,400);
    assert.equal((await place(2,10.046)).status,400);
    const accepted=await place(2,10.044);
    assert.equal(accepted.status,200);
    assert.equal((await accepted.json()).order.total,14000);
  },env);
});

test("S1 stock aggregates portions, serializes competing buyers and releases only once", async t => {
  const file = tempDatabase(t);
  let id;
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    const create = (body) => api("products", { headers, body });
    await create({ titleRu:"SKU", titleUz:"SKU", stock:2, price:25000, pricingMode:"portion",
      portionOptions:[{labelRu:"S",labelUz:"S",price:25000},{labelRu:"M",labelUz:"M",price:30000}] });
    await create({titleRu:"Other", titleUz:"Other", stock:1, price:1000});
    const stock = async () => (await get("catalog")).products.find(p=>p.id===1).stock;
    const [small,large] = (await get("catalog")).products.find(p=>p.id===1).portionOptions;
    const item = (quantity, portionId=small.id) => ({productId:1, quantity, portionId});
    const place = (items,key) => api("public/orders", {
      headers:{...mobile, "Idempotency-Key":key.repeat(32)},
      body:{payment:{method:"cash"},address:{addressLine:"Test"},items},
    });
    assert.equal((await place([item(3)],"a")).status,409);
    assert.equal((await place([{productId:2,quantity:1},item(2),item(1,large.id)],"b")).status,409);
    assert.equal((await place([item(1),item(1.5)],"e")).status,400);
    assert.equal(await stock(),2);
    assert.equal((await get("products")).items.find(p=>p.id===2).stock,1);
    const pair = [item(1),item(1,large.id)];
    const responses = await Promise.all(["a","b"].map(key=>place(pair,key)));
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
    const winner = responses.findIndex(r=>r.ok);
    const result = await responses[winner].json();
    id = result.order.id;
    assert.equal(result.order.total,55000);
    assert.deepEqual(await (await place(pair,["a","b"][winner])).json(), result);
    assert.equal(await stock(),0);
    assert.equal((await place([item(1)],"c")).status,409);
    const db = new Database(file);
    assert.equal(db.prepare("SELECT count(*) FROM orders").pluck().get(),1);
    db.close();
  },env);
  await withServer(file, async (get,api)=>{
    const till = await login(api,cashier,"cashier");
    const cancel = () => api("cashier/orders/"+id,{headers:till,method:"PUT",body:{status:"canceled"}});
    assert.equal((await cancel()).status,200);
    assert.equal((await cancel()).status,200);
    assert.equal((await get("catalog")).products.find(p=>p.id===1).stock,2);
  },env);
});

test("S1 deleting an account needs confirmation and removes all sign-ins without deleting sales", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (request,api,messages)=>{
    const headers = await enableLocalSms(api);
    const register = async () => {
      const {requestToken}=await request("auth/register",registration);
      return request("auth/register",{requestToken,phone:registration.phone,otp:messages.at(-1).otp});
    };
    const {token,account}=await register();
    const second=await request("auth/login",registration);
    const auth = token => ({...mobile,authorization:"Bearer "+token});
    const remove = (confirmDeletion) => api("public/account",{
      method:"DELETE",headers:auth(token),body:{confirmDeletion},
    });
    assert.equal((await remove(false)).status,400);
    assert.equal((await api("public/account",{headers:auth(token)})).status,200);
    await api("products",{headers,body:{titleRu:"SKU",titleUz:"SKU",price:25000,stock:2}});
    const db = new Database(file);
    t.after(()=>db.close());
    db.prepare("INSERT INTO customer_addresses (customer_id,title,address_line,created_at,updated_at) VALUES (1,'A','Local',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run();
    const body={items:[{productId:1,quantity:1}],customerPhone:registration.phone,customerName:registration.fullName,
      address:{addressLine:"Synthetic Lane"},payment:{method:"cash"}};
    const purchase=await api("public/orders",{headers:{...auth(token),"Idempotency-Key":"d".repeat(32)},body});
    const {order}=await purchase.json();
    assert.equal((await remove(true)).status,409);
    const cashierHeaders=await login(api,cashier,"cashier");
    for (const status of ["cooking","delivered"]) {
      assert.equal((await api("cashier/orders/"+order.id,{headers:cashierHeaders,method:"PUT",body:{status}})).status,200);
    }
    const res=await remove(true);
    assert.equal(res.status,200);
    assert.equal((await res.json()).deleted,true);
    for (const key of [token,second.token]) {
      assert.equal((await api("public/account",{headers:auth(key)})).status,401);
    }
    assert.equal((await remove(true)).status,401);
    assert.equal((await api("public/auth/login",{headers:mobile,body:registration})).status,401);
    for (const table of ["customers","customer_addresses","customer_otp_requests","customer_sessions","bonus_transactions"]) {
      assert.equal(db.prepare("SELECT count(*) FROM "+table).pluck().get(),0,table);
    }
    assert.deepEqual(db.prepare("SELECT customer_phone,customer_name,address_text,status,total FROM orders").get(),
      {customer_phone:"",customer_name:"",address_text:"",status:"delivered",total:25000});
    assert.equal(db.prepare("SELECT count(*) FROM order_items").pluck().get(),1);
    assert.doesNotMatch(db.prepare("SELECT response FROM cash_checkouts").pluck().get(),/Synthetic Lane|00000000000/);
    const again=await register();
    assert.notEqual(again.account.customer.id, account.customer.id);
    assert.equal(again.account.orders.length,0);
    assert.equal(again.account.customer.bonusBalance,0);
  },env);
});

test("S1 discarding a session never deletes the registered customer", async t => {
  await withServer(tempDatabase(t), async (request,api,messages)=>{
    await enableLocalSms(api);
    const {requestToken}=await request("auth/register",registration);
    const {token}=await request("auth/register",{requestToken,phone:registration.phone,otp:messages.at(-1).otp});
    const headers={...mobile,authorization:"Bearer "+token};
    assert.equal((await api("public/account",{headers,method:"DELETE"})).status,400);
    assert.equal((await api("public/auth/session",{headers,method:"DELETE"})).status,200);
    assert.equal((await api("public/account",{headers})).status,401);
    assert.ok((await request("auth/login",registration)).token);
  },env);
});

test("S1 v4 upgrade keeps prior stock and never refunds an unreserved order", async t => {
  const file = tempDatabase(t);
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    const result = await api("products", { headers, body: {
      titleRu: "Legacy", titleUz: "Legacy", stock: 2, price: 1000,
    } });
    assert.equal(result.status, 200);
    await get("orders", { address: { addressLine: "Test" }, items: [{ productId: 1, quantity: 1 }] });
  }, env);
  const db = new Database(file);
  t.after(() => db.close());
  // In v4 a sale had no reservation and did not change the reported count.
  db.exec(`
    DROP TABLE stock_reservations;
    ALTER TABLE products DROP COLUMN stock_limited;
    UPDATE products SET stock = 2;
    PRAGMA user_version = 4;
  `);
  await withServer(file, async (get, api) => {
    const item = async () => (await get("catalog")).products[0];
    assert.equal((await item()).stock, 2);
    assert.equal(db.pragma("user_version", { simple: true }), 6);
    assert.equal(db.prepare("SELECT stock_limited FROM products").pluck().get(), 1);
    const headers = await login(api, cashier, "cashier");
    const response = await api("cashier/orders/1", { method: "PUT", headers, body: { status: "canceled" } });
    assert.equal(response.status, 200);
    assert.equal((await item()).stock, 2);
    assert.deepEqual(db.pragma("foreign_key_check"), []);
  }, env);
});

test("S1 repeated Poster snapshot cannot resell units held by a pending checkout", async t => {
  const file = tempDatabase(t);
  const fixture = { ...env, TEST_POSTER: JSON.stringify([{
    product_id: "limited", product_name: "Test", price: 1000, stock: 2,
  }]) };
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    const till = await login(api, cashier, "cashier");
    const db = new Database(file);
    t.after(() => db.close());
    db.exec(`UPDATE poster_settings SET account_name='fixture', access_token='dummy',
      import_categories=0, import_products=1, import_images=0`);
    const sync = async () => assert.equal((await api("poster/sync", { headers, body: {} })).status, 200);
    const stock = async () => (await get("catalog")).products[0].stock;
    await sync();
    const body = { address: { addressLine: "Test" }, items: [{ productId: 1, quantity: 2 }] };
    const { order } = await get("orders", body);
    assert.equal(await stock(), 0);
    await sync();
    await sync();
    assert.equal(await stock(), 0);
    assert.equal((await api("public/orders", { headers: mobile, body })).status, 409);
    const response = await api("cashier/orders/" + order.id, {
      method: "PUT", headers: till, body: { status: "canceled" },
    });
    assert.equal(response.status, 200);
    assert.equal(await stock(), 2);
  }, fixture);
});

test("manual category position survives equal POS ranks, product count, stale edits and restart", async t => {
  const file = tempDatabase(t);
  const readIds = rows => rows.map(row => row.id);
  await withServer(file, async (get, api) => {
    const headers = await login(api, admin);
    for (const name of ["Alpha", "Beta"]) {
      const response = await api("categories", {headers, body: {nameRu: name, nameUz: name}});
      assert.equal(response.status, 200);
    }
    const product = await api("products", {headers, body: {
      titleRu: "Test", titleUz: "Test", price: 5000, stock: 3, categoryId: 1,
    }});
    assert.equal(product.status, 200);
    const db = new Database(file);
    try {
      db.exec("UPDATE categories SET sort_order = 0");
      assert.deepEqual(readIds((await get("catalog")).categories), [1, 2]);
      const change = {headers, method: "PATCH", body: {before: [1, 2], id: 2, position: 1}};
      assert.equal((await api("categories", change)).status, 200);
      assert.equal((await api("categories", change)).status, 409);
      db.exec("UPDATE categories SET sort_order = 20 WHERE id = 2");
      assert.deepEqual(readIds((await get("categories")).items), [2, 1]);
      assert.deepEqual(readIds((await get("catalog")).categories), [2, 1]);
      assert.deepEqual(readIds((await (await api("categories", {headers})).json()).items), [2, 1]);
    } finally { db.close(); }
  }, env);
  await withServer(file, async (get, api) => {
    assert.deepEqual(readIds((await get("catalog")).categories), [2, 1]);
    const headers = await login(api, admin);
    const move = position => api("categories", {headers, method: "PATCH", body: {before: [2, 1], id: 2, position}});
    assert.equal((await move(0)).status, 400);
    assert.equal((await move(2)).status, 200);
    assert.deepEqual(readIds((await get("catalog")).categories), [1, 2]);
  }, env);
});
