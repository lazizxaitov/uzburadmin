import { createHash } from "node:crypto";
import { getDb, nowIso } from "@/lib/db";
import { NextResponse } from "next/server";

import { sendOrderToPoster } from "@/lib/poster-orders";
import { sendOrderToIiko } from "@/lib/iiko-orders";
import { settleStock } from "@/lib/order-stock";
import { createPublicOrder, reservePublicOrder } from "@/lib/public-orders";
import { rateLimit, requirePublicApiKey } from "@/lib/public-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authError = await requirePublicApiKey();
  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: authError.status });
  }
  const rateError = await rateLimit();
  if (rateError) {
    return NextResponse.json({ error: rateError.message }, { status: rateError.status });
  }

  const body = await request.json().catch(() => null);
  // Reserve before any POS side effects. A lost response must not create a second sale.
  const key = body?.payment?.method === "cash" ? request.headers.get("Idempotency-Key") : null;
  const db = getDb();
  if (key) {
    if (!/^[a-f0-9]{32}$/.test(key)) {
      return NextResponse.json({ error: "Invalid request ID" }, { status: 400 });
    }
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([request.headers.get("authorization"), body])).digest("hex");
    const result = db.prepare(
      "INSERT OR IGNORE INTO cash_checkouts (request_id, fingerprint, created_at) VALUES (?, ?, ?)"
    ).run(key, fingerprint, nowIso());
    if (!result.changes) {
      const existing = db.prepare("SELECT fingerprint, response FROM cash_checkouts WHERE request_id = ?")
        .get(key) as { fingerprint: string; response: string | null };
      if (existing.fingerprint !== fingerprint || !existing.response) {
        return NextResponse.json({ error: "Проверьте заказ в истории" }, { status: 409 });
      }
      return NextResponse.json(JSON.parse(existing.response));
    }
  }
  const prepared = reservePublicOrder(body);
  if (!prepared.ok) {
    if (key) db.prepare("DELETE FROM cash_checkouts WHERE request_id = ?").run(key);
    return NextResponse.json({ error: prepared.error }, { status: prepared.status });
  }

  try {
    const [posterSync, iikoSync] = await Promise.all([
      sendOrderToPoster(prepared.value),
      sendOrderToIiko(prepared.value),
    ]);

    const finish = db.transaction(() => {
      const order = createPublicOrder(prepared.value, {
        posterIncomingOrderId: posterSync.ok ? posterSync.incomingOrderId : "",
        posterTransactionId: posterSync.ok ? posterSync.transactionId : "",
        posterSyncStatus: posterSync.status,
        posterSyncError:
          posterSync.status === "success"
            ? ""
            : posterSync.message,
        iikoOrderId: iikoSync.ok ? iikoSync.orderId : "",
        iikoCorrelationId: iikoSync.ok ? iikoSync.correlationId : "",
        iikoSyncStatus: iikoSync.status,
        iikoSyncError: iikoSync.status === "success" ? "" : iikoSync.message,
      });

      const response = {
        ok: true,
        order,
        posterSync: { ok: posterSync.ok, status: posterSync.status },
        iikoSync: { ok: iikoSync.ok, status: iikoSync.status },
      };
      if (key) {
        db.prepare("UPDATE cash_checkouts SET response = ? WHERE request_id = ?")
          .run(JSON.stringify(response), key);
      }
      return response;
    });
    return NextResponse.json(finish());
  } catch (error) {
    settleStock(prepared.value.externalId, "canceled");
    throw error;
  }
}
