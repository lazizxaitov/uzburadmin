import { NextRequest, NextResponse } from "next/server";

import { getCashierSession } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db";
import { applyOrderStatus, isOrderStatus } from "@/lib/order-status";

export const runtime = "nodejs";

// Кассир может двигать заказ вперёд по шагам или отменить его.
const allowedTransitions: Record<string, Set<string>> = {
  new: new Set(["new", "accepted", "cooking", "canceled"]),
  accepted: new Set(["accepted", "cooking", "ready", "on_way", "canceled"]),
  cooking: new Set(["cooking", "ready", "on_way", "delivered", "canceled"]),
  ready: new Set(["ready", "on_way", "delivered", "canceled"]),
  on_way: new Set(["on_way", "delivered", "canceled"]),
  delivered: new Set(["delivered"]),
  canceled: new Set(["canceled"]),
};

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCashierSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = Number((await params).id);
  if (!id) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (body?.action === "confirm_cash") {
    const db = getDb();
    const result = db.transaction(() => {
      const order = db.prepare(`
        SELECT total, status, payment_method, payment_status FROM orders WHERE id = ?
      `).get(id) as { total: number; status: string; payment_method: string; payment_status: string } | undefined;
      if (!order) return 404;
      if (order.payment_method !== "cash" || order.status !== "delivered") return 409;
      if (order.payment_status === "paid") return 200;
      if (!["pending", ""].includes(order.payment_status)) return 409;
      const now = nowIso();
      db.prepare("INSERT INTO cash_receipts (order_id, amount, received_at) VALUES (?, ?, ?)")
        .run(id, order.total, now);
      db.prepare("UPDATE orders SET payment_status = 'paid', updated_at = ? WHERE id = ?").run(now, id);
      return 200;
    }).immediate();
    return result === 200
      ? NextResponse.json({ ok: true, paymentStatus: "paid" })
      : NextResponse.json({ error: "Невозможно подтвердить оплату этого заказа" }, { status: result });
  }
  const nextStatus = body?.status?.toString().trim() ?? "";
  const cancelReason = body?.cancelReason?.toString().trim() ?? "";
  if (!isOrderStatus(nextStatus)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const order = getDb()
    .prepare("SELECT id, status FROM orders WHERE id = ?")
    .get(id) as { id: number; status: string } | undefined;
  if (!order) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!allowedTransitions[order.status]?.has(nextStatus)) {
    return NextResponse.json(
      { error: `Нельзя изменить статус ${order.status} на ${nextStatus}` },
      { status: 409 },
    );
  }

  // Бонусы начисляются внутри applyOrderStatus только при переходе в «delivered».
  const result = applyOrderStatus(id, nextStatus, { cancelReason });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
