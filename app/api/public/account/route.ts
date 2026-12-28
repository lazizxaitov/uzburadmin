import { NextResponse } from "next/server";

import { getDb, nowIso } from "@/lib/db";
import { pollIikoOrderStatusesQuick } from "@/lib/iiko-status-sync";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";
import { serializeCustomerAccount } from "@/lib/public-customer-account";
import {
  normalizePhone,
  requireCustomerSession,
} from "@/lib/public-customer-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit();
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }
  // Свежие статусы заказов из iiko (запасной вариант к вебхуку).
  await pollIikoOrderStatusesQuick();

  const session = requireCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json({
    ok: true,
    account: serializeCustomerAccount(session.customer_id),
  });
}

export async function PUT(request: Request) {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit();
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }

  const session = requireCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const fullName = body?.fullName?.toString().trim() ?? "";
  const submittedPhone = body?.phone == null
    ? session.phone
    : normalizePhone(body.phone);

  if (!fullName) {
    return NextResponse.json({ error: "Укажите имя" }, { status: 400 });
  }
  if (submittedPhone !== session.phone) {
    return NextResponse.json(
      { error: "Номер телефона нельзя изменить после регистрации" },
      { status: 409 },
    );
  }

  const db = getDb();
  const now = nowIso();
  db.transaction(() => {
    db.prepare(
      `UPDATE customers
       SET full_name = ?, updated_at = ?
       WHERE id = ?`
    ).run(fullName, now, session.customer_id);

    db.prepare(
      "UPDATE orders SET customer_name = ?, updated_at = ? WHERE customer_phone = ?"
    ).run(fullName, now, session.phone);
  })();

  return NextResponse.json({
    ok: true,
    account: serializeCustomerAccount(session.customer_id),
  });
}

export async function DELETE(request: Request) {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit();
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }

  // Legacy clients also sent a bare DELETE to discard an unexpected login token.
  const body = await request.json().catch(() => null);
  const db = getDb();
  return db.transaction(() => {
    const session = requireCustomerSession(request);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (body?.confirmDeletion !== true) {
      return NextResponse.json({ error: "Подтвердите удаление аккаунта" }, { status: 400 });
    }
    const { phone, customer_id: id } = session;
    if (db.prepare(`SELECT 1 FROM orders WHERE customer_phone = ?
      AND status NOT IN ('delivered', 'canceled', 'cancelled') LIMIT 1`).get(phone)) {
      return NextResponse.json({ error: "Есть активные заказы" }, { status: 409 });
    }

    // Account history is linked by phone. A later registration must not inherit
    // purchases, addresses or rewards. Retain sale lines, totals and receipts.
    db.prepare(`UPDATE orders SET customer_name = '', customer_phone = '', address_text = '',
      updated_at = ? WHERE customer_phone = ?`).run(nowIso(), phone);
    db.prepare(`UPDATE cash_checkouts SET response = json_set(response,
      '$.order.customerPhone', '', '$.order.addressText', '')
      WHERE json_valid(response) AND json_extract(response, '$.order.customerPhone') = ?`).run(phone);
    db.prepare("DELETE FROM customer_otp_requests WHERE phone = ?").run(phone);
    // Foreign keys cascade to all sessions, saved addresses and personal bonuses.
    db.prepare("DELETE FROM customers WHERE id = ?").run(id);
    return NextResponse.json({ ok: true, deleted: true });
  }).immediate();
}
