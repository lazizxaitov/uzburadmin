import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth";
import { hashPassword } from "@/lib/credentials";
import { getDb, nowIso } from "@/lib/db";
import { validateDeliveryConfiguration } from "@/lib/delivery-validation";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const item = getDb().prepare(`
    SELECT id, cafe_name, phone, address, work_hours,
           delivery_zone_enabled, delivery_center_lat, delivery_center_lng, delivery_radius_km,
           delivery_fee, min_order, currency, bonus_enabled, bonus_percent, bonus_redeem_amount,
           card_payment_enabled, cash_payment_enabled, card_payment_text,
           payme_qr_image_url, click_qr_image_url, support_phone, instagram, telegram,
           splash_image_url, splash_title_ru, splash_title_uz, splash_subtitle_ru, splash_subtitle_uz,
           splash_show_once, catalog_mode, plum_base_url, plum_username,
           eskiz_enabled, eskiz_email, eskiz_from, eskiz_callback_url,
           eskiz_notify_on_register, eskiz_notify_on_order_created, eskiz_notify_on_order_status,
           COALESCE(NULLIF(cashier_username, ''), ?) AS cashier_username, updated_at
    FROM settings WHERE id = 1
  `).get(process.env.CASHIER_USER?.trim() ?? "");
  return NextResponse.json({ item });
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const cafeName = body?.cafeName?.toString()?.trim();
  if (!cafeName) {
    return NextResponse.json({ error: "Укажите название заведения" }, { status: 400 });
  }

  const workHours = body?.workHours?.toString()?.trim() ?? "";
  const deliveryZoneEnabled = body?.deliveryZoneEnabled === true;
  const deliveryCenterLat = Number(body?.deliveryCenterLat ?? 41.3111);
  const deliveryCenterLng = Number(body?.deliveryCenterLng ?? 69.2797);
  const deliveryRadiusKm = Number(body?.deliveryRadiusKm ?? 10);
  const deliveryConfigError = validateDeliveryConfiguration({
    work_hours: workHours,
    delivery_zone_enabled: deliveryZoneEnabled ? 1 : 0,
    delivery_center_lat: deliveryCenterLat,
    delivery_center_lng: deliveryCenterLng,
    delivery_radius_km: deliveryRadiusKm,
  });
  if (deliveryConfigError) {
    return NextResponse.json({ error: deliveryConfigError }, { status: 400 });
  }

  const db = getDb();
  const cashierUsername = body?.cashierUsername?.toString().trim() ?? "";
  const cashierPassword = typeof body?.cashierPassword === "string" ? body.cashierPassword : "";
  if (cashierPassword && (!cashierUsername || !cashierPassword.trim())) {
    return NextResponse.json({ error: "Укажите логин и пароль кассы" }, { status: 400 });
  }
  if (cashierUsername && !cashierPassword) {
    const current = db.prepare("SELECT cashier_username FROM settings WHERE id = 1")
      .pluck().get() || process.env.CASHIER_USER?.trim();
    if (cashierUsername !== current) {
      return NextResponse.json({ error: "При смене логина укажите новый пароль кассы" }, { status: 400 });
    }
  }

  const plumBaseUrl = body?.plumBaseUrl?.toString().trim() || null;
  const plumPassword = body?.plumPassword?.toString().trim() || "";
  const result = db.prepare(`
    UPDATE settings
    SET cafe_name = ?, phone = ?, address = ?, work_hours = ?,
        delivery_zone_enabled = ?, delivery_center_lat = ?, delivery_center_lng = ?, delivery_radius_km = ?,
        delivery_fee = ?,
        min_order = ?, currency = ?, bonus_enabled = ?, bonus_percent = ?, bonus_redeem_amount = ?,
        card_payment_enabled = ?, cash_payment_enabled = ?, card_payment_text = ?,
        payme_qr_image_url = ?, click_qr_image_url = ?, support_phone = ?,
        instagram = ?, telegram = ?, splash_image_url = ?, splash_title_ru = ?,
        splash_title_uz = ?, splash_subtitle_ru = ?, splash_subtitle_uz = ?,
        splash_show_once = ?, catalog_mode = ?, mobile_api_key = COALESCE(NULLIF(?, ''), mobile_api_key),
        plum_base_url = COALESCE(?, plum_base_url), plum_username = COALESCE(?, plum_username),
        plum_password = COALESCE(NULLIF(?, ''), plum_password),
        eskiz_enabled = ?, eskiz_email = COALESCE(?, eskiz_email),
        eskiz_password = COALESCE(NULLIF(?, ''), eskiz_password), eskiz_from = ?, eskiz_callback_url = ?,
        eskiz_notify_on_register = ?, eskiz_notify_on_order_created = ?,
        eskiz_notify_on_order_status = ?,
        cashier_username = COALESCE(?, cashier_username),
        cashier_password_hash = COALESCE(?, cashier_password_hash),
        updated_at = ?
    WHERE id = 1 AND (plum_base_url = COALESCE(?, plum_base_url) OR ? OR (plum_password = '' AND ?))
  `).run(
    cafeName,
    body?.phone?.toString()?.trim() ?? "",
    body?.address?.toString()?.trim() ?? "",
    workHours,
    deliveryZoneEnabled ? 1 : 0,
    deliveryCenterLat,
    deliveryCenterLng,
    deliveryRadiusKm,
    Number(body?.deliveryFee ?? 0),
    Number(body?.minOrder ?? 0),
    body?.currency?.toString()?.trim() ?? "сум",
    body?.bonusEnabled === false ? 0 : 1,
    Math.min(100, Math.max(0, Number(body?.bonusPercent ?? 0) || 0)),
    Number(body?.bonusRedeemAmount ?? 0),
    body?.cardPaymentEnabled === false ? 0 : 1,
    body?.cashPaymentEnabled === false ? 0 : 1,
    body?.cardPaymentText?.toString() ?? "",
    body?.paymeQrImageUrl?.toString()?.trim() ?? "",
    body?.clickQrImageUrl?.toString()?.trim() ?? "",
    body?.supportPhone?.toString()?.trim() ?? "",
    body?.instagram?.toString()?.trim() ?? "",
    body?.telegram?.toString()?.trim() ?? "",
    body?.splashImageUrl?.toString()?.trim() ?? "",
    body?.splashTitleRu?.toString()?.trim() ?? "",
    body?.splashTitleUz?.toString()?.trim() ?? "",
    body?.splashSubtitleRu?.toString()?.trim() ?? "",
    body?.splashSubtitleUz?.toString()?.trim() ?? "",
    body?.splashShowOnce === false ? 0 : 1,
    "real",
    body?.mobileApiKey?.toString()?.trim() ?? "",
    plumBaseUrl,
    body?.plumUsername?.toString()?.trim() ?? null,
    plumPassword,
    body?.eskizEnabled === true ? 1 : 0,
    body?.eskizEmail?.toString()?.trim() ?? null,
    body?.eskizPassword?.toString()?.trim() ?? "",
    body?.eskizFrom?.toString()?.trim() || "4546",
    body?.eskizCallbackUrl?.toString()?.trim() ?? "",
    body?.eskizNotifyOnRegister === false ? 0 : 1,
    body?.eskizNotifyOnOrderCreated === false ? 0 : 1,
    body?.eskizNotifyOnOrderStatus === false ? 0 : 1,
    cashierPassword ? cashierUsername : null,
    cashierPassword ? hashPassword(cashierPassword) : null,
    nowIso(),
    plumBaseUrl,
    plumPassword ? 1 : 0,
    process.env.PLUM_PASSWORD?.trim() ? 0 : 1,
  );
  if (!result.changes) {
    return NextResponse.json({ error: "При смене адреса Plum укажите пароль заново" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
