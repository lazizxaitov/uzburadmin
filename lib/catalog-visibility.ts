import { getDb } from "./db";

// Shared by both public read paths, banner targets and checkout. A stale
// cart must never bypass the category rule by submitting just the SKU.
export const VISIBLE_PRODUCT = "p.is_active = 1 AND (p.category_id IS NULL OR c.is_active = 1)";
export const STOCK_TRACKED = "(p.synced_from_iiko = 0 OR p.stock <> 0 OR p.stock_limited = 1)";

export const PRODUCT_FIELDS = `p.id, p.poster_id, p.iiko_id, p.category_id, p.title_ru, p.title_uz,
  p.description_title_ru, p.description_title_uz, p.description_text_ru, p.description_text_uz,
  p.price, p.price_text_ru, p.price_text_uz, p.pricing_mode, p.stock, p.is_active, p.is_popular,
  ${STOCK_TRACKED} AS stock_tracked, p.synced_from_poster, p.synced_from_iiko, p.created_at, p.updated_at`;

export const CATEGORY_ORDER = `c.admin_position IS NULL, c.admin_position ASC,
  product_count DESC, c.sort_order ASC, c.created_at DESC, c.id ASC`;

export const CATEGORY_FIELDS = `c.id, c.poster_id, c.iiko_id, c.name_ru, c.name_uz, c.slug, c.image_url,
  COALESCE(c.admin_position, c.sort_order) AS sort_order,
  c.is_active, c.synced_from_poster, c.synced_from_iiko, c.created_at, c.updated_at`;

export const CATALOG_HEADERS = { "Cache-Control": "private, no-store" };

export function publicBanners() {
  const db = getDb();
  const banners = db.prepare(
    "SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, created_at DESC"
  ).all() as Record<string, unknown>[];
  if (!banners.length) return [];
  const products = new Set(db.prepare(`SELECT p.id FROM products p
    LEFT JOIN categories c ON c.id = p.category_id WHERE ${VISIBLE_PRODUCT}`).pluck().all());
  const categories = new Set(db.prepare("SELECT id FROM categories WHERE is_active = 1").pluck().all());
  return banners.filter(banner => {
    switch (banner.banner_type) {
      case "product": return products.has(banner.target_product_id);
      case "category": return categories.has(banner.target_category_id);
      case "products": {
        const ids = String(banner.target_product_ids ?? "").split(",").filter(id => products.has(Number(id)));
        banner.target_product_ids = ids.join(",");
        return ids.length > 0;
      }
      default: return true;
    }
  });
}
