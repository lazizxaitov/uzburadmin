"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type OrderItem = {
  order_id: number;
  product_id: number | null;
  title: string;
  price: number;
  quantity: number;
  total: number;
};

export type Order = {
  id: number;
  external_id: string | null;
  customer_name: string;
  customer_phone: string;
  status: string;
  address_text: string;
  branch_id: number | null;
  branch_name: string;
  order_type?: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  bonus_earned: number;
  payment_method: string | null;
  payment_provider: string | null;
  payment_status: string | null;
  cash_received_at: string | null;
  payment_card_mask: string | null;
  poster_incoming_order_id: string | null;
  poster_transaction_id: string | null;
  poster_sync_status: string | null;
  poster_sync_error: string | null;
  accepted_at: string | null;
  on_way_at: string | null;
  delivered_at: string | null;
  canceled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItem[];
};

export function matchesOrder(order: Order, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (/^[#№]?[0-9]+$/.test(q) && (q.length < 5 || /^[#№]/.test(q))) {
    return String(order.id) === q.replace(/^[#№]/, "");
  }
  return [order.external_id, order.customer_name, order.customer_phone, String(order.id)]
    .some(value => value?.toLowerCase().includes(q));
}

export function useCashierOrders(pollIntervalMs?: number) {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [updated, setUpdated] = useState("");
  const pending = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;

    const timer = window.setTimeout(() => {
      if (pending.current !== controller) return;
      controller.abort();
      pending.current = null;
      setFailed(true);
      setLoading(false);
    }, 12000);
    fetch("/api/cashier/orders", { cache: "no-store", signal })
      .then(async (response) => {
        if (signal.aborted) return;
        if (response.status === 401) {
          router.push("/cashier/login");
          return;
        }
        if (!response.ok) throw new Error(`Cashier orders: HTTP ${response.status}`);

        const data = await response.json();
        if (signal.aborted) return;
        if (!Array.isArray(data.items)) throw new Error("Invalid orders");
        setOrders(data.items);
        setUpdated(new Date().toLocaleString("ru-RU"));
        setFailed(false);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (signal.aborted) return;
        pending.current = null;
        setLoading(false);
      });
  }, [router]);

  useEffect(() => {
    load();
    const timer = pollIntervalMs
      ? window.setInterval(() => {
          if (!pending.current) load();
        }, pollIntervalMs)
      : undefined;

    return () => {
      window.clearInterval(timer);
      pending.current?.abort();
    };
  }, [load, pollIntervalMs]);

  function refresh() {
    setLoading(true);
    load();
  }

  return { orders, loading, refresh, load, failed, updated };
}
