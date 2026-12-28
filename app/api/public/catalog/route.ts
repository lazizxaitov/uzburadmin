import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { maybeAutoSyncPoster } from "@/lib/poster-sync";
import { maybeAutoSyncIiko } from "@/lib/iiko-sync";
import { loadModifierGroups, modifierPriceForSize, parseAutoTriggers } from "@/lib/product-modifiers";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";
import { resolvePublicUrl } from "@/lib/public-url";

export const runtime = "nodejs";

export async function GET() {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit();
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }
  await Promise.all([maybeAutoSyncPoster(), maybeAutoSyncIiko()]);

  const db = getDb();
  const settings = db.prepare("SELECT * FROM settings WHERE id = 1").get() as
    | Record<string, unknown>
    | undefined;
  const banners = db
    .prepare("SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, created_at DESC")
    .all() as Array<Record<string, unknown>>;
  const categories = db.prepare(`
    SELECT c.*, COUNT(p.id) AS product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
    WHERE c.is_active = 1
    GROUP BY c.id
    ORDER BY product_count DESC, c.sort_order ASC, c.created_at DESC
  `).all() as Array<Record<string, unknown>>;
  const products = db.prepare(
    `
      SELECT p.*, c.name_ru as category_name_ru, c.name_uz as category_name_uz
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = 1 AND (p.category_id IS NULL OR c.is_active = 1)
      ORDER BY p.is_popular DESC, p.created_at DESC
    `
  ).all() as Array<Record<string, unknown>>;
  const images = db.prepare("SELECT product_id, url FROM product_images ORDER BY sort_order ASC").all() as Array<{ product_id: number; url: string }>;
  const portionRows = db
    .prepare("SELECT product_id, id, label_ru, label_uz, price, iiko_size_id FROM portion_options ORDER BY id ASC")
    .all() as Array<{
    product_id: number;
    id: number;
    label_ru: string;
    label_uz: string;
    price: number;
    iiko_size_id: string;
  }>;

  const imagesByProduct = new Map<number, string[]>();
  for (const row of images) {
    const list = imagesByProduct.get(row.product_id) ?? [];
    list.push(row.url);
    imagesByProduct.set(row.product_id, list);
  }

  const portionsByProduct = new Map<
    number,
    Array<{ id: number; label_ru: string; label_uz: string; price: number }>
  >();
  for (const row of portionRows) {
    const list = portionsByProduct.get(row.product_id) ?? [];
    list.push({
      id: row.id,
      label_ru: row.label_ru,
      label_uz: row.label_uz,
      price: row.price,
    });
    portionsByProduct.set(row.product_id, list);
  }

  const modifiersByProduct = loadModifierGroups(undefined, { onlyActive: true });

  const enrichedProducts = products.map((item) => ({
    ...item,
    images: imagesByProduct.get(Number(item.id)) ?? [],
    portionOptions: portionsByProduct.get(Number(item.id)) ?? [],
    modifierGroups: (modifiersByProduct.get(Number(item.id)) ?? []).map((group) => ({
      id: group.id,
      name_ru: group.name_ru,
      name_uz: group.name_uz,
      min_qty: group.min_qty,
      max_qty: group.max_qty,
      free_qty: group.free_qty,
      is_hidden: group.is_hidden === 1,
      manual_rules: group.manual_rules === 1,
      options: group.options.map((option) => ({
        id: option.id,
        name_ru: option.name_ru,
        name_uz: option.name_uz,
        price: option.price,
        max_qty: option.max_qty,
        default_qty: option.default_qty,
        // Когда опция добавляется сама: "always", "o:<id опции>", "p:<id размера>".
        auto_triggers: parseAutoTriggers(option.auto_triggers),
        // Цена модификатора для каждого размера товара: { portionId: цена }.
        portion_prices: Object.fromEntries(
          portionRows
            .filter((portion) => portion.product_id === Number(item.id) && portion.iiko_size_id)
            .map((portion) => [String(portion.id), modifierPriceForSize(option, portion.iiko_size_id)]),
        ),
      })),
    })),
  }));

  const resolvedSettings = settings
    ? {
        ...settings,
        splash_image_url: await resolvePublicUrl(
          typeof settings.splash_image_url === "string" ? settings.splash_image_url : "",
        ),
        payme_qr_image_url: await resolvePublicUrl(
          typeof settings.payme_qr_image_url === "string" ? settings.payme_qr_image_url : "",
        ),
        click_qr_image_url: await resolvePublicUrl(
          typeof settings.click_qr_image_url === "string" ? settings.click_qr_image_url : "",
        ),
      }
    : settings;

  const resolvedBanners = await Promise.all(
    banners.map(async (item) => ({
      ...item,
      image_url: await resolvePublicUrl(
        typeof item.image_url === "string" ? item.image_url : "",
      ),
    })),
  );

  const resolvedCategories = await Promise.all(
    categories.map(async (item) => ({
      ...item,
      image_url: await resolvePublicUrl(
        typeof item.image_url === "string" ? item.image_url : "",
      ),
    })),
  );

  const resolvedProducts = await Promise.all(
    enrichedProducts.map(async (item) => ({
      ...item,
      images: await Promise.all(
        ((item.images as string[] | undefined) ?? []).map((url) => resolvePublicUrl(url)),
      ),
    })),
  );

  return NextResponse.json({
    settings: resolvedSettings,
    banners: resolvedBanners,
    categories: resolvedCategories,
    products: resolvedProducts,
  });
}
