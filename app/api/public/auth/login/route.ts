import { NextResponse } from "next/server";

import { verifyPassword } from "@/lib/credentials";
import { getDb } from "@/lib/db";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";
import { serializeCustomerAccount } from "@/lib/public-customer-account";
import {
  createCustomerSession,
  normalizePhone,
} from "@/lib/public-customer-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit("customer");
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }

  const body = await request.json().catch(() => null);
  const phone = normalizePhone(body?.phone);
  const password = body?.password?.toString() ?? "";

  if (!phone || !password.trim()) {
    return NextResponse.json(
      { error: "Укажите телефон и пароль" },
      { status: 400 }
    );
  }

  const customer = getDb()
    .prepare(
      `SELECT id, password_hash, is_active
       FROM customers
       WHERE phone = ?
       LIMIT 1`
    )
    .get(phone) as
    | {
        id: number;
        password_hash: string;
        is_active: number;
      }
    | undefined;

  if (!customer?.is_active || !verifyPassword(customer.password_hash, password.trim())) {
    return NextResponse.json({ error: "Неверный телефон или пароль" }, { status: 401 });
  }
  const token = createCustomerSession(customer.id);
  return NextResponse.json({
    ok: true,
    token,
    account: serializeCustomerAccount(customer.id),
  });
}
