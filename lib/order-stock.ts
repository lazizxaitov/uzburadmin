import "server-only";

import { getDb, nowIso } from "./db";

// Only a debit recorded by this checkout can be reversed. Legacy orders and
// untracked iiko products have no reservation. Repeated events are harmless.
export function settleStock(externalId: string, outcome: "delivered" | "canceled") {
  const db = getDb();
  db.transaction(() => {
    const rows = db.prepare(`
      DELETE FROM stock_reservations WHERE external_id = ? RETURNING product_id, quantity
    `).all(externalId) as { product_id: number; quantity: number }[];
    if (outcome === "delivered") return;
    const release = db.prepare("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?");
    for (const row of rows) release.run(row.quantity, nowIso(), row.product_id);
  }).immediate();
}
