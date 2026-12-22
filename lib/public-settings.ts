import "server-only";

import { getDb } from "./db";
import { resolvePublicUrl } from "./public-url";

// Both public endpoints share this projection. New settings stay private by default.
export async function getPublicSettings() {
  const row = getDb().prepare(`
    SELECT id, cafe_name, phone, address, work_hours,
           delivery_zone_enabled, delivery_center_lat, delivery_center_lng,
           delivery_radius_km, delivery_fee, min_order, currency,
           bonus_enabled, bonus_percent, bonus_redeem_amount,
           card_payment_enabled, cash_payment_enabled, card_payment_text,
           payme_qr_image_url, click_qr_image_url, support_phone, instagram, telegram,
           splash_image_url, splash_title_ru, splash_title_uz,
           splash_subtitle_ru, splash_subtitle_uz, splash_show_once,
           catalog_mode, updated_at
    FROM settings WHERE id = 1
  `).get() as {
    payme_qr_image_url: string;
    click_qr_image_url: string;
    splash_image_url: string;
  } | undefined;

  if (!row) return null;
  return {
    ...row,
    payme_qr_image_url: await resolvePublicUrl(row.payme_qr_image_url),
    click_qr_image_url: await resolvePublicUrl(row.click_qr_image_url),
  };
}
