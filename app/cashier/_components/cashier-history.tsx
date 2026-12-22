"use client";

import { statusLabels } from "@/lib/staff-labels";
import Link from "next/link";
import { useMemo, useState } from "react";

import { matchesOrder, useCashierOrders } from "./use-cashier-orders";


function formatMoney(value: number) {
  return new Intl.NumberFormat("ru-RU").format(value) + " сум";
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Tashkent",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function PosterSyncBadge({
  status,
  error,
}: {
  status: string | null;
  error: string | null;
}) {
  if (status === "success") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
        Отправлено в Poster
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
        Не отправлено в Poster{error ? `: ${error}` : ""}
      </div>
    );
  }

  if (status === "skipped") {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700">
        Poster выключен
      </div>
    );
  }

  return null;
}

export default function CashierHistory() {
  const { orders, loading, failed, updated, refresh } = useCashierOrders();
  const [confirming, setConfirming] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function receiveCash(id: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/cashier/orders/${id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm_cash" }),
      });
      if (!response.ok) throw new Error();
      setConfirming(null);
      refresh();
    } catch {
      setError("Не удалось подтвердить оплату. Обновите заказ и повторите.");
    } finally {
      setBusy(false);
    }
  }
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return orders
      .filter((item) => item.status === "delivered" || item.status === "canceled")
      .filter((item) => (status === "all" ? true : item.status === status))
      .filter(item => matchesOrder(item, normalized));
  }, [orders, query, status]);

  return (
    <div className="min-h-screen grainy px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[var(--stroke)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">
              Uzbur
            </p>
            <h1 className="mt-2 text-3xl font-extrabold text-[var(--ink)]">История кассы</h1>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/cashier"
              className="rounded-2xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm font-bold text-[var(--ink)] shadow-sm"
            >
              Активные заказы
            </Link>
            <button
              onClick={refresh}
              className="rounded-2xl bg-[var(--brand-strong)] px-4 py-3 text-sm font-bold text-white shadow-[var(--shadow-soft)]"
            >
              Обновить
            </button>
          </div>
        </header>

        <div className="flex flex-wrap gap-3 rounded-3xl border border-[var(--stroke)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по номеру, имени, телефону"
            className="h-12 min-w-[260px] flex-1 rounded-2xl border border-[var(--stroke)] bg-white px-4 text-sm text-[var(--ink)] outline-none focus:border-[var(--brand)]"
          />
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="h-12 rounded-2xl border border-[var(--stroke)] bg-white px-4 text-sm text-[var(--ink)] outline-none focus:border-[var(--brand)]"
          >
            <option value="all">Все</option>
            <option value="delivered">Доставлен</option>
            <option value="canceled">Отклонен</option>
          </select>
        </div>

        {failed && (
          <div role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-950">
            Не удалось обновить заказы. {updated && `Показаны данные на ${updated}.`}
            <button type="button" disabled={loading} className="ml-3 font-bold underline" onClick={refresh}>Повторить</button>
          </div>
        )}
        {failed && !updated ? null : loading ? (
          <div className="rounded-3xl border border-[var(--stroke)] bg-[var(--surface)] p-8 text-sm text-[var(--muted)] shadow-[var(--shadow)]">
            Загрузка истории...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl border border-[var(--stroke)] bg-[var(--surface)] p-8 text-sm text-[var(--muted)] shadow-[var(--shadow)]">
            История заказов пуста.
          </div>
        ) : (
          <div className="grid gap-5 xl:grid-cols-2">
            {filtered.map((order) => (
              <article
                key={order.id}
                className="rounded-3xl border border-[var(--stroke)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">
                      Заказ #{order.id}
                      {order.external_id && <span className="block mt-1 break-all tracking-normal">{order.external_id}</span>}
                    </p>
                    <h2 className="mt-2 text-2xl font-extrabold text-[var(--ink)]">
                      {statusLabels[order.status] ?? order.status}
                    </h2>
                    <p className="mt-2 text-sm text-[var(--muted)]">
                      Создан: {formatDate(order.created_at)}
                    </p>
                    <div className="mt-3">
                      <PosterSyncBadge
                        status={order.poster_sync_status}
                        error={order.poster_sync_error}
                      />
                    </div>
                  </div>
                  <p className="text-xl font-extrabold text-[var(--ink)]">
                    {formatMoney(order.total)}
                  </p>
                </div>
                <div className="mt-4 space-y-2 text-sm text-[var(--ink)]">
                  <p><b>Клиент:</b> {order.customer_name || "Без имени"}</p>
                  <p><b>Телефон:</b> {order.customer_phone || "—"}</p>
                  {order.branch_name ? <p><b>Филиал:</b> {order.branch_name}</p> : null}
                  <p><b>Адрес:</b> {order.address_text || "Самовывоз"}</p>
                  {order.items.map((item, index) => (
                    <p key={index}>{item.title} × {item.quantity} · {formatMoney(item.total)}</p>
                  ))}
                  <p><b>Оплата:</b> {order.payment_method === "cash"
                    ? (order.payment_status === "paid" ? "Наличные приняты" : "Наличные не подтверждены")
                    : order.payment_method || "—"} {order.cash_received_at && formatDate(order.cash_received_at)}</p>
                  {order.status === "delivered" && order.payment_method === "cash" &&
                    ["", "pending"].includes(order.payment_status ?? "") && (
                    confirming === order.id ? (
                      <div className="space-y-2">
                        <p>Получено наличными {formatMoney(order.total)} за заказ #{order.id}?</p>
                        <button disabled={busy} className="rounded-xl bg-[var(--brand-strong)] px-3 py-2 text-white"
                          onClick={() => receiveCash(order.id)}>Подтвердить получение</button>
                        <button disabled={busy} className="ml-3" onClick={() => setConfirming(null)}>Назад</button>
                        {error && <p role="alert" className="text-red-700">{error}</p>}
                      </div>
                    ) : (
                      <button className="rounded-xl border border-[var(--stroke)] bg-white px-3 py-2 font-semibold"
                        disabled={busy} onClick={() => { setError(""); setConfirming(order.id); }}>Принять наличные</button>
                    )
                  )}
                  {order.status === "delivered" ? (
                    <p><b>Доставлен:</b> {formatDate(order.delivered_at)}</p>
                  ) : null}
                  {order.status === "canceled" ? (
                    <>
                      <p><b>Отклонен:</b> {formatDate(order.canceled_at)}</p>
                      <p><b>Причина:</b> {order.cancel_reason || "Не указана"}</p>
                    </>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
