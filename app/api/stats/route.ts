import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { COUNTED_ORDER } from "@/lib/order-totals";

export const runtime = "nodejs";

type PeriodMetrics = {
  orders: number;
  revenue: number;
  avgTicket: number;
};

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  // All report windows and chart buckets use Tashkent civil days (UTC+05).
  const day = "date(o.created_at, '+5 hours')";
  const todayKey = db.prepare("SELECT date('now', '+5 hours')").pluck().get() as string;
  const windowSql = `${day} BETWEEN date(?, ?) AND ?`;
  const period = (days: number) => [todayKey, `-${days - 1} days`, todayKey];

  const getPeriodMetrics = db.prepare(`
    SELECT
      COUNT(1) as orders,
      COALESCE(SUM(total), 0) as revenue,
      COALESCE(AVG(total), 0) as avgTicket
    FROM orders o
    WHERE ${windowSql} AND ${COUNTED_ORDER}
  `);

  const mapPeriod = (value: unknown): PeriodMetrics => {
    const row = value as
      | { orders?: number; revenue?: number; avgTicket?: number }
      | undefined;
    return {
      orders: Number(row?.orders ?? 0),
      revenue: Number(row?.revenue ?? 0),
      avgTicket: Math.round(Number(row?.avgTicket ?? 0)),
    };
  };

  const today = mapPeriod(getPeriodMetrics.get(...period(1)));
  const week = mapPeriod(getPeriodMetrics.get(...period(7)));
  const month = mapPeriod(getPeriodMetrics.get(...period(30)));

  const topProducts = db.prepare(`
    SELECT
      oi.title as title,
      SUM(oi.quantity) as quantity,
      SUM(oi.total) as revenue
    FROM order_items oi
    INNER JOIN orders o ON o.id = oi.order_id
    WHERE ${windowSql}
      AND ${COUNTED_ORDER}
    GROUP BY oi.title
    HAVING SUM(oi.quantity) > 0
    ORDER BY quantity DESC, revenue DESC, title ASC
    LIMIT 5
  `).all(...period(30)) as Array<{
    title: string;
    quantity: number;
    revenue: number;
  }>;

  const lowProducts = db.prepare(`
    SELECT
      oi.title as title,
      SUM(oi.quantity) as quantity,
      SUM(oi.total) as revenue
    FROM order_items oi
    INNER JOIN orders o ON o.id = oi.order_id
    WHERE ${windowSql}
      AND ${COUNTED_ORDER}
    GROUP BY oi.title
    HAVING SUM(oi.quantity) > 0
    ORDER BY quantity ASC, revenue ASC, title ASC
    LIMIT 5
  `).all(...period(30)) as Array<{
    title: string;
    quantity: number;
    revenue: number;
  }>;

  const trendRows = db.prepare(`
    SELECT
      ${day} as day,
      COUNT(1) as orders,
      COALESCE(SUM(total), 0) as revenue
    FROM orders o
    WHERE ${windowSql} AND ${COUNTED_ORDER}
    GROUP BY ${day}
    ORDER BY day ASC
  `).all(...period(7)) as Array<{
    day: string;
    orders: number;
    revenue: number;
  }>;

  return NextResponse.json({
    today,
    week,
    month,
    topProducts: topProducts.map((item) => ({
      title: item.title,
      quantity: Number(item.quantity ?? 0),
      revenue: Number(item.revenue ?? 0),
    })),
    lowProducts: lowProducts.map((item) => ({
      title: item.title,
      quantity: Number(item.quantity ?? 0),
      revenue: Number(item.revenue ?? 0),
    })),
    trend: trendRows.map((item) => ({
      day: item.day,
      orders: Number(item.orders ?? 0),
      revenue: Number(item.revenue ?? 0),
    })),
  });
}
