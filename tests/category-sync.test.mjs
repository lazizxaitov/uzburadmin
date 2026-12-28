import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import Database from "better-sqlite3";
import { tempDatabase, withServer } from "./server.mjs";

const admin = { username: "test-admin", password: randomBytes(24).toString("hex") };
const names = ["Pizza", "Dobavki fast food", "Chicken", "Lavash", "Bar",
  "Saboy paket", "Dobavki saboy", "Pizza karobka saboy"];
const ranks = [4, 7, 8, 9, 1, 5, 14, 6];
const hidden = names.slice(5);
const image = "/uploads/latest.jpg";
const posImage = "http://127.0.0.1:9/source.jpg";

function fixture(provider, missing = false) {
  const groups = names.map((name, i) => ({
    id: "group-" + i, name, isHidden: false,
    items: Array.from({length: names.length - i}, (_, j) => ({
      productId: i + "-" + j, name: "SKU " + i + "-" + j, sizePrices: [{sizeId: "s", price: 1000}],
    })),
  })).filter(g => !missing || g.name === "Pizza");
  const env = { ADMIN_USER: admin.username, ADMIN_PASS: admin.password, AUTH_SECRET: randomBytes(32).toString("hex") };
  if (provider === "iiko") return {...env, TEST_IIKO: JSON.stringify({itemsGroups: groups})};
  return {...env,
    TEST_POSTER_CATEGORIES: JSON.stringify(groups.map((g, i) => ({
      category_id: g.id, category_name: g.name, sort_order: ranks[i], photo: posImage,
    }))),
    TEST_POSTER: JSON.stringify(groups.flatMap(g => g.items.map(p => ({
      product_id: p.productId, menu_category_id: g.id, product_name: p.name, price: 1000, stock: 10,
    })))),
  };
}

async function session(file, provider, run, missing = false) {
  await withServer(file, async (get, api) => {
    const response = await api("auth/login", {body: admin});
    assert.equal(response.status, 200);
    const headers = {cookie: response.headers.get("set-cookie").split(";")[0]};
    await get("settings");
    const db = new Database(file, {fileMustExist: true});
    try {
      const settings = provider + "_settings";
      const creds = provider === "poster" ? "account_name='fixture', access_token='dummy'"
        : "app_id='dummy', client_secret='dummy', api_login='dummy', organization_id='local', base_url='http://127.0.0.1:9'";
      db.exec(`UPDATE ${settings} SET ${creds}, import_images=1, import_categories=1, import_products=1,
        auto_sync_enabled=1, auto_sync_interval_minutes=30`);
      const list = async () => (await (await api("categories", {headers})).json()).items;
      const write = async (id, body, method = "PUT") => {
        const res = await api("categories" + (id ? "/" + id : ""), {headers, method, body});
        assert.equal(res.status, 200, await res.text());
      };
      // An ordinary catalog read invokes the real automatic sync when the saved timestamp is due.
      const read = async minutes => {
        const time = new Date(Date.now() - minutes * 60000).toISOString();
        db.prepare(`UPDATE ${settings} SET last_sync_at=?`).run(time);
        const result = await get("catalog");
        const record = db.prepare(`SELECT last_sync_at, last_sync_error FROM ${settings}`).get();
        assert.equal(record.last_sync_error, "");
        assert.equal(record.last_sync_at !== time, minutes >= 30);
        return result;
      };
      await run({list, write, read, get, db});
    } finally { db.close(); }
  }, fixture(provider, missing));
}

const copy = row => ({nameRu: row.name_ru, nameUz: row.name_uz, slug: row.slug});
const labels = rows => rows.map(x => x.name_ru);
const expected = ["Pizza", "Chicken", "Lavash", "Bar", "Dobavki fast food"];

for (const provider of ["iiko", "poster"]) {
  test(provider + " category image, position beyond third and three hides survive 30-minute auto sync", async t => {
    const file = tempDatabase(t);
    let selected;
    const check = async ({read, list, get}, minutes) => {
      const {categories, products} = await read(minutes);
      const row = (await list()).find(c => c.id === selected);
      console.log(provider, minutes, "minutes", row.image_url, labels(categories), "hidden", (await list()).filter(c => c.admin_hidden).length);
      assert.deepEqual(labels(categories), expected);
      assert.deepEqual(labels((await get("categories")).items), expected);
      assert.ok(products.every(p => !hidden.includes(p.category_name_ru)));
      assert.ok((await get("products")).items.every(p => !hidden.includes(p.category_name_ru)));
      assert.deepEqual(labels((await list()).filter(c => c.admin_hidden && !c.is_active)), hidden);
      assert.equal(row.image_url, image);
      assert.equal(new URL(categories.at(-1).image_url).pathname, image);
    };
    await session(file, provider, async ctx => {
      const {read, list, write} = ctx;
      await read(31);
      const rows = await list();
      assert.deepEqual(labels(rows), names);
      selected = rows[1].id;
      for (const imageUrl of ["/uploads/first.jpg", image]) {
        await write(selected, {...copy(rows[1]), imageUrl});
      }
      for (const position of [3, 4, 5]) {
        await write(null, {id: selected, position, before: (await list()).map(c => c.id)}, "PATCH");
        assert.equal((await list())[position - 1].id, selected);
      }
      for (const c of rows.slice(5)) await write(c.id, {...copy(c), isActive: false, imageUrl: c.image_url});
      await check(ctx, 29);
      await check(ctx, 31);
    });
    await session(file, provider, async ctx => {
      await check(ctx, 31);
      await check(ctx, 61);
    });
  });
}

test("iiko temporary category absence retains operator photo, position and hide on return", async t => {
  const file = tempDatabase(t);
  let rows;
  await session(file, "iiko", async ({list, read, write}) => {
    await read(31);
    rows = await list();
    await write(rows[1].id, {...copy(rows[1]), imageUrl: image});
    await write(rows[5].id, {...copy(rows[5]), isActive: false});
    await write(null, {id: rows[1].id, position: 5, before: rows.map(c => c.id)}, "PATCH");
  });
  await session(file, "iiko", async ({read}) => {
    assert.deepEqual(labels((await read(31)).categories), ["Pizza"]);
  }, true);
  await session(file, "iiko", async ({list, read}) => {
    const {categories} = await read(31);
    assert.equal(categories[4].id, rows[1].id);
    assert.equal((await list()).find(c => c.id === rows[1].id).image_url, image);
    assert.equal((await list()).find(c => c.id === rows[5].id).admin_hidden, 1);
    assert.ok(!labels(categories).includes(names[5]));
  });
});

test("category text edits and independent visibility changes leave the latest upload intact", async t => {
  await session(tempDatabase(t), "poster", async ({read, list, write}) => {
    await read(31);
    const c = (await list())[1];
    await write(c.id, {...copy(c), imageUrl: image});
    await write(c.id, {...copy(c), nameUz: "Updated"});
    assert.equal((await list())[1].image_url, image);
    await write(c.id, {isActive: false}, "PATCH");
    const latest = (await list())[1];
    assert.equal(latest.image_url, image);
    assert.equal(latest.name_uz, "Updated");
    assert.equal(latest.admin_hidden, 1);
    await write(c.id, {isActive: true}, "PATCH");
    assert.equal((await list())[1].is_active, 1);
  });
});

test("Poster still owns untouched remote images and respects the image setting and source visibility", async t => {
  await session(tempDatabase(t), "poster", async ({read, list, db, write}) => {
    await read(31);
    const first = (await list())[0];
    assert.equal(first.image_url, posImage);
    const old = "http://127.0.0.1:9/before.jpg";
    db.prepare("UPDATE categories SET image_url = ?, source_active = 0, is_active = 0 WHERE id = ?").run(old, first.id);
    await write(first.id, {isActive: false}, "PATCH");
    await write(first.id, {isActive: true}, "PATCH");
    assert.equal((await list())[0].is_active, 0);
    db.exec("UPDATE poster_settings SET import_images=0");
    await read(31);
    assert.equal((await list())[0].image_url, old);
    assert.equal((await list())[0].is_active, 1);
    db.exec("UPDATE poster_settings SET import_images=1");
    await read(31);
    assert.equal((await list())[0].image_url, posImage);
  });
});
