import "server-only";

import { getDb } from "@/lib/db";
import { CUSTOMER_TOTALS } from "@/lib/order-totals";

type CustomerRow = {
  id: number;
  full_name: string;
  phone: string;
  email: string;
  bonus_balance: number;
  total_spent: number;
  total_orders: number;
  is_active: number;
};

export function getCustomerById(customerId: number) {
  return getDb()
    .prepare(
      `SELECT c.id, c.full_name, c.phone, c.email, c.bonus_balance, c.is_active, ${CUSTOMER_TOTALS}
       FROM customers c
       LEFT JOIN orders o ON o.customer_phone = c.phone
       WHERE c.id = ?
       GROUP BY c.id`
    )
    .get(customerId) as CustomerRow | undefined;
}

export function serializeCustomerAccount(customerId: number) {
  const db = getDb();
  const customer = getCustomerById(customerId);
  if (!customer) return null;

  const addresses = db
    .prepare(
      `SELECT id, title, address_line, entrance, floor, comment, latitude, longitude, is_default
       FROM customer_addresses
       WHERE customer_id = ?
       ORDER BY is_default DESC, created_at DESC`
    )
    .all(customerId) as Array<{
    id: number;
    title: string;
    address_line: string;
    entrance: string;
    floor: string;
    comment: string;
    latitude: number | null;
    longitude: number | null;
    is_default: number;
  }>;

  const orders = db
    .prepare(
      `SELECT id, external_id, status, order_type, payment_status, total, delivery_fee, subtotal, bonus_earned, created_at, address_text
       FROM orders
       WHERE customer_phone = ?
       ORDER BY created_at DESC`
    )
    .all(customer.phone) as Array<{
    id: number;
    external_id: string | null;
    order_type: string;
    payment_status: string;
    status: string;
    total: number;
    delivery_fee: number;
    subtotal: number;
    bonus_earned: number;
    created_at: string;
    address_text: string;
  }>;

  const orderIds = orders.map((item) => item.id);
  const orderItems = orderIds.length
    ? (db
        .prepare(
          `SELECT order_id, product_id, title, price, quantity, total, options_json
           FROM order_items
           WHERE order_id IN (${orderIds.map(() => "?").join(",")})
           ORDER BY id ASC`
        )
        .all(...orderIds) as Array<{
        order_id: number;
        product_id: number | null;
        options_json: string;
        title: string;
        price: number;
        quantity: number;
        total: number;
      }>)
    : [];

  const bonusTransactions = db
    .prepare(
      `SELECT id, order_id, amount, transaction_type, description, created_at
       FROM bonus_transactions
       WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .all(customerId) as Array<{
    id: number;
    order_id: number | null;
    amount: number;
    transaction_type: string;
    description: string;
    created_at: string;
  }>;

  const externalIds = new Map(orders.map(order => [order.id, order.external_id || `ORD-${order.id}`]));
  const credited = new Map<number, number>();
  for (const entry of bonusTransactions) {
    if (entry.order_id && entry.transaction_type === "earned") {
      credited.set(entry.order_id, (credited.get(entry.order_id) ?? 0) + Number(entry.amount));
    }
  }
  const itemsByOrder = new Map<number, typeof orderItems>();
  for (const item of orderItems) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  return {
    customer: {
      id: customer.id,
      fullName: customer.full_name,
      phone: customer.phone,
      email: customer.email,
      bonusBalance: Number(customer.bonus_balance ?? 0),
      totalSpent: Number(customer.total_spent ?? 0),
      totalOrders: Number(customer.total_orders ?? 0),
    },
    addresses: addresses.map((item) => ({
      id: item.id,
      title: item.title,
      addressLine: item.address_line,
      entrance: item.entrance,
      floor: item.floor,
      comment: item.comment,
      latitude: item.latitude,
      longitude: item.longitude,
      isDefault: Number(item.is_default ?? 0) === 1,
    })),
    bonusTransactions: bonusTransactions.map((item) => ({
      id: item.id,
      orderId: item.order_id,
      externalId: item.order_id ? externalIds.get(item.order_id) : null,
      amount: Number(item.amount ?? 0),
      type: item.transaction_type,
      description: item.description,
      createdAt: item.created_at,
    })),
    orders: orders.map((order) => ({
      id: order.external_id?.trim() ? order.external_id : `ORD-${order.id}`,
      status: order.status === "cancelled" ? "canceled" : order.status,
      orderType: order.order_type,
      paymentStatus: order.payment_status,
      total: Number(order.total ?? 0),
      subtotal: Number(order.subtotal ?? 0),
      deliveryFee: Number(order.delivery_fee ?? 0),
      bonusEarned: credited.get(order.id) ?? 0,
      createdAt: order.created_at,
      addressText: order.address_text,
      items: (itemsByOrder.get(order.id) ?? []).map((item) => ({
        ...repeatSelection(item.options_json),
        productId: item.product_id?.toString() ?? "",
        title: item.title,
        price: Number(item.price ?? 0),
        quantity: Number(item.quantity ?? 0),
        total: Number(item.total ?? 0),
      })),
    })),
  };
}

function repeatSelection(raw: string) {
  if (!raw) return {};
  try {
    const options = JSON.parse(raw);
    return {
      titleUz: typeof options.titleUz === "string" ? options.titleUz : undefined,
      portionId: options.portion?.id,
      modifiers: options.modifiers?.map((option: { id: number; quantity: number }) => ({
        id: option.id, quantity: option.quantity,
      })),
    };
  } catch {
    // A malformed legacy snapshot cannot be repeated without a fresh selection.
    return { requiresSelection: true };
  }
}
