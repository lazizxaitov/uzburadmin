import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import Database from "better-sqlite3";

import { tempDatabase, withServer } from "./server.mjs";

const secret = () => randomBytes(32).toString("hex");
const admin = { username: "test-admin", password: secret() };
const env = {
  AUTH_SECRET: secret(),
  ADMIN_USER: admin.username, ADMIN_PASS: admin.password,
};
const mobile = { "x-api-key": "integration-only" };

async function login(api) {
  const res = await api("auth/login", { body: admin });
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie");
  assert.ok(cookie.includes("HttpOnly") && cookie.includes("Secure") && cookie.includes("SameSite=lax"));
  return { cookie: cookie.split(";")[0] };
}


const order = { address: { addressLine: "Fixture" }, items: [{ productId: 1, quantity: 1 }] };

function source(provider, { hidden = false, categoryHidden = false, missing = false, sizesHidden = false } = {}) {
  const products = missing ? [] : [{
    product_id: "p1", menu_category_id: "c1", product_name: "Amber", stock: 9,
    price: 18000, hidden: Number(hidden),
  }];
  if (provider === "poster") {
    return { ...env, TEST_POSTER: JSON.stringify(products),
      TEST_POSTER_CATEGORIES: JSON.stringify([{ category_id: "c1", category_name: "Group", hidden: Number(categoryHidden) }]) };
  }
  const items = products.map(p => ({ productId: p.product_id, name: p.product_name,
    isHidden: hidden, sizePrices: [{sizeId:"s",price:p.price,isHidden:sizesHidden}] }));
  // A nonempty mirror distinguishes a temporarily absent item from an invalid empty menu.
  if (!sizesHidden) items.push({productId:"other", name:"Other", sizePrices:[{sizeId:"s",price:20000}]});
  return { ...env, TEST_IIKO: JSON.stringify({itemsGroups:[
    {id:"c1",name:"Group",isHidden:categoryHidden,items},
  ]}) };
}

async function scenario(file, provider, options, run) {
  await withServer(file, async (get, api) => {
    const headers = await login(api);
    await get("catalog");
    const db = new Database(file);
    try {
      if (provider === "poster") {
        db.exec("UPDATE poster_settings SET account_name='fixture',access_token='dummy',import_categories=1,import_products=1");
      } else {
        db.exec("UPDATE iiko_settings SET app_id='dummy',client_secret='dummy',api_login='dummy',organization_id='local',base_url='http://127.0.0.1:9',import_categories=1,import_products=1");
      }
      const sync = async () => {
        const res = await api(provider+"/sync",{headers,body:{}});
        assert.equal(res.status,200);
      };
      const row = async kind => (await (await api(kind,{headers})).json()).items.find(x=>x.id===1);
      const edit = async (kind,active) => {
        const product = kind==="products";
        const body = product ? {titleRu:"Amber",titleUz:"Amber",categoryId:1,price:18000,stock:9}
          : {nameRu:"Group",nameUz:"Group",slug:"group-c1"};
        if (active!==undefined) body.isActive=active;
        const res=await api(kind+"/1",{headers,method:"PUT",body});
        assert.equal(res.status,200);
      };
      const check = async (stage,visible,kind="products") => {
        const {products,categories} = await get("catalog");
        const items = (await get("products")).items;
        const shown = list => list.some(p=>p.id===1);
        const active = (await row(kind))?.is_active;
        if (visible) {
          assert.equal("admin_hidden" in products[0], false);
          assert.equal("source_active" in items[0], false);
        }
        const payload = { ...order, items:[...order.items] };
        const rejected = !visible && await api("public/orders",{headers:mobile,body:payload});
        console.log(provider,kind,stage,{catalog:shown(products),products:shown(items),admin:active,checkout:rejected?.status});
        assert.equal(shown(products),visible,stage);
        assert.equal(shown(items),visible);
        assert.equal(active,Number(visible));
        const group=categories.find(c=>c.id===1);
        if (group) assert.equal(group.product_count,products.filter(p=>p.category_id===1).length);
        if (!visible) {
          assert.equal(rejected.status,400);
          const confirm=await api("public/payments/plum/confirm",{headers:mobile,body:{...payload,session:1,otp:"000000"}});
          assert.equal(confirm.status,400);
          assert.equal(db.prepare("SELECT COUNT(*) FROM orders").pluck().get(),1);
          assert.deepEqual(db.prepare("SELECT title,price,quantity FROM order_items").get(),{title:"Amber",price:18000,quantity:1});
        }
      };
      await run({sync,row,edit,check,get,db,headers,api});
    } finally { db.close(); }
  },source(provider,options));
}

for (const provider of ["poster","iiko"]) {
  for (const kind of ["products","categories"]) {
    test(provider+" "+kind+" hide survives restart, two syncs and provider downtime", async t=>{
      const file=tempDatabase(t);
      await scenario(file,provider,{},async ({sync,edit,check,get})=>{
        await sync();
        await check("initial",true,kind);
        assert.equal((await get("orders",order)).order.subtotal,18000);
        await edit(kind,false);
        await check("immediate",false,kind);
      });
      await scenario(file,provider,{},async ({sync,edit,check})=>{
        await check("restart",false,kind);
        await sync();
        await sync();
        await check("sync x2",false,kind);
        await edit(kind,undefined);
        await check("unrelated edit",false,kind);
        await edit(kind,true);
        await check("operator show",true,kind);
        await edit(kind,false);
      });
      const disabled = kind==="products" ? {hidden:true} : {categoryHidden:true};
      await scenario(file,provider,disabled,async ({sync,edit,check})=>{
        await sync();
        await edit(kind,true);
        await check("operator show while source inactive",false,kind);
      });
      await scenario(file,provider,{},async ({sync,check})=>{
        await sync();
        await check("source re-enabled",true,kind);
      });
    });
  }

  test(provider+" missing and returning SKU keeps its explicit hide",async t=>{
    const file=tempDatabase(t);
    await scenario(file,provider,{},async ({sync,edit,get})=>{
      await sync();
      await get("orders",order);
      await edit("products",false);
    });
    await scenario(file,provider,{missing:true},async ({sync,check})=>{
      await sync();
      await check("missing",false);
    });
    await scenario(file,provider,{},async ({sync,check,edit})=>{
      await sync();
      await check("returned",false);
      await edit("products",true);
      await check("shown",true);
    });
  });
}

test("iiko: all sizes hidden cannot leave the previous price on sale", async t => {
  const file = tempDatabase(t);
  await scenario(file, "iiko", {}, async ({sync, get}) => {
    await sync();
    await get("orders", order);
  });
  await scenario(file, "iiko", {sizesHidden: true}, async ({sync, check, edit}) => {
    await sync();
    await edit("products", true);
    await check("no available sizes", false);
  });
});

test("v3 inactive imports stay hidden until operator and provider both allow them", async t => {
  const file = tempDatabase(t);
  await scenario(file, "poster", {}, async ({sync, get}) => {
    await sync();
    await get("orders", order);
  });
  const db = new Database(file);
  for (const table of ["products", "categories"]) {
    db.exec(`UPDATE ${table} SET is_active=0;
      ALTER TABLE ${table} DROP COLUMN admin_hidden;
      ALTER TABLE ${table} DROP COLUMN source_active;`);
  }
  db.pragma("user_version=3");
  db.close();
  await scenario(file, "poster", {}, async ({sync, check, row, edit, db}) => {
    assert.equal(db.pragma("user_version", {simple:true}), 6);
    for (const key of ["products", "categories"]) {
      assert.equal((await row(key)).admin_hidden, 1);
      assert.equal((await row(key)).source_active, 0);
    }
    await sync();
    await check("v3 after sync", false);
    await edit("categories", true);
    await check("still hidden", false);
    await edit("products", true);
    await check("v3 explicit show", true);
  });
});

test("manual products, category, banner targets and mixed carts agree", async t => {
  await scenario(tempDatabase(t), "poster", {}, async ({api, headers, edit, get, db, row}) => {
    const create = async (kind, body) => {
      const res = await api(kind, {headers, body});
      assert.equal(res.status, 200);
    };
    await create("categories", {nameRu:"A", nameUz:"A", isActive:false});
    await create("products", {titleRu:"Amber", titleUz:"Amber", categoryId:1, price:18000, stock:9, isActive:false});
    await create("products", {titleRu:"Other", titleUz:"Other", price:10000, stock:8});
    for (const target of [
      {bannerType:"product", targetProductId:1},
      {bannerType:"category", targetCategoryId:1},
      {bannerType:"products", targetProductIds:[1,2]},
    ]) {
      await create("banners", {titleRu:"Banner", titleUz:"Banner", useTargetImage:true, ...target});
    }
    assert.equal((await row("products")).admin_hidden, 1);
    await edit("products", true);
    assert.equal((await row("products")).category_is_active, 0);
    const {products, banners} = await get("catalog");
    assert.deepEqual(products.map(p=>p.id), [2]);
    assert.equal(banners.length, 1);
    assert.equal(banners[0].target_product_ids, "2");
    assert.equal((await get("banners")).items[0].target_product_ids, "2");
    assert.equal((await get("categories")).items.length, 0);
    const stocks = db.prepare("SELECT stock FROM products ORDER BY id");
    const mixed = {...order, items:[...order.items, {productId:2,quantity:1}]};
    assert.equal((await api("public/orders", {headers:mobile, body:mixed})).status, 400);
    assert.deepEqual(stocks.pluck().all(), [9,8]);
    assert.equal(db.prepare("SELECT COUNT(*) FROM orders").pluck().get(), 0);
    await edit("categories", true);
    assert.equal((await get("banners")).items.length, 3);
    assert.equal((await get("orders", mixed)).order.subtotal, 28000);
  });
});

test("S1 iiko mirror only owns iiko rows and keeps manual and Poster order links", async t=>{
  const file=tempDatabase(t);
  await scenario(file,"iiko",{},async ({api,headers,get,sync,db})=>{
    await api("categories",{headers,body:{nameRu:"Manual",nameUz:"Manual"}});
    await api("products",{headers,body:{titleRu:"QA",titleUz:"QA",price:1000,stock:5,categoryId:1,
      pricingMode:"portion",portionOptions:[{labelRu:"S",labelUz:"S",price:1000}],
      modifierGroups:[{nameRu:"Sauce",nameUz:"Sous",minQty:0,maxQty:2,freeQty:1,
        options:[{nameRu:"K",nameUz:"K",price:250,maxQty:2}]}]}});
    const sku=(await get("catalog")).products[0];
    await get("orders",{...order,items:[{productId:sku.id,quantity:1,portionId:sku.portionOptions[0].id}]});
    await api("products",{headers,body:{titleRu:"Poster",titleUz:"Poster",price:3000,stock:6}});
    db.exec("UPDATE products SET poster_id='poster', synced_from_poster=1 WHERE id=2");
    await sync();
    await sync();
    const products=(await get("catalog")).products;
    const after=products.find(p=>p.id===sku.id);
    assert.ok(after,"manual SKU retained");
    assert.equal(after.category_id,1);
    assert.deepEqual(after.portionOptions,sku.portionOptions);
    assert.deepEqual(after.modifierGroups,sku.modifierGroups);
    assert.equal(products.find(p=>p.id===2).poster_id,"poster");
    assert.equal(db.prepare("SELECT product_id FROM order_items").pluck().get(),sku.id);
    assert.ok(products.some(p=>p.iiko_id==="p1"));
  });
  await scenario(file,"iiko",{missing:true},async ({sync,get})=>{
    await sync();
    const products=(await get("catalog")).products;
    assert.equal(products.some(p=>p.iiko_id==="p1"),false);
    assert.equal(products.some(p=>p.id===1),true);
    assert.equal(products.some(p=>p.id===2),true);
  });
});

test("S1 unknown iiko stock is distinct from a limited SKU depleted to zero", async t=>{
  await scenario(tempDatabase(t),"iiko",{},async ({api,get,sync,db})=>{
    await sync();
    const item=async()=> (await get("products")).items.find(p=>p.id===1);
    assert.equal((await item()).stock_tracked,0);
    await get("orders",order);
    db.exec("UPDATE products SET stock=1 WHERE id=1");
    await get("orders",order);
    await sync();
    assert.equal((await item()).stock,0);
    assert.equal((await item()).stock_tracked,1);
    assert.equal((await api("public/orders",{headers:mobile,body:order})).status,409);
  });
});
