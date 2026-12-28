import { NextResponse } from "next/server";

import { hashPassword } from "@/lib/credentials";
import { createOtpRequest, verifyOtpRequest } from "@/lib/customer-otp";
import { getDb, nowIso } from "@/lib/db";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";
import { serializeCustomerAccount } from "@/lib/public-customer-account";
import { createCustomerSession, normalizePhone } from "@/lib/public-customer-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit("register");
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }

  const body = await request.json().catch(() => null);
  const phone = normalizePhone(body?.phone);
  const otp = String(body?.otp ?? "").trim();
  const requestToken = String(body?.requestToken ?? "").trim();
  if (!phone) return NextResponse.json({ error: "Укажите телефон" }, { status: 400 });

  const db = getDb();
  if (!requestToken && !otp) {
    const fullName = String(body?.fullName ?? "").trim();
    const password = typeof body?.password === "string" ? body.password.trim() : "";
    if (!fullName || password.length < 4) {
      return NextResponse.json({ error: "Укажите имя, телефон и пароль" }, { status: 400 });
    }
    const existing = db.prepare(
      "SELECT id FROM customers WHERE phone = ? AND (password_hash != '' OR is_active != 1)"
    ).get(phone);
    if (existing) {
      return NextResponse.json({ error: "Номер недоступен для регистрации" }, { status: 409 });
    }
    try {
      const challenge = await createOtpRequest({
        purpose: "register", phone, payload: { fullName, passwordHash: hashPassword(password) },
      });
      return NextResponse.json({ ok: true, requiresOtp: true, ...challenge, phone });
    } catch {
      return NextResponse.json({ error: "Не удалось отправить SMS" }, { status: 400 });
    }
  }

  if (!requestToken || !/^\d{6}$/.test(otp)) {
    return NextResponse.json({ error: "Укажите код и идентификатор запроса" }, { status: 400 });
  }
  return db.transaction(() => {
    const verified = verifyOtpRequest({ requestToken, purpose: "register", phone, otp });
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: verified.status });
    }
    const { fullName, passwordHash } = verified.payload;
    if (typeof fullName !== "string" || !fullName || typeof passwordHash !== "string" || !passwordHash) {
      return NextResponse.json({ error: "Повторите регистрацию" }, { status: 400 });
    }
    // Only an active guest may become a registered customer. Never replace an existing login.
    const now = nowIso();
    const customer = db.prepare(
      `INSERT INTO customers (full_name, phone, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET
         full_name = excluded.full_name, password_hash = excluded.password_hash,
         updated_at = excluded.updated_at
       WHERE customers.password_hash = '' AND customers.is_active = 1
       RETURNING id`
    ).get(fullName, verified.phone, passwordHash, now, now) as { id: number } | undefined;
    if (!customer) {
      return NextResponse.json({ error: "Номер недоступен для регистрации" }, { status: 409 });
    }
    const token = createCustomerSession(customer.id);
    return NextResponse.json({ ok: true, token, account: serializeCustomerAccount(customer.id) });
  }).immediate();
}
