// Current and legacy spellings. Keep open orders in the existing metrics.
export const COUNTED_ORDER = "o.status NOT IN ('canceled', 'cancelled')";

// Join the complete history before filtering. Only customers without any
// local history should fall back to manually entered totals.
export const CUSTOMER_TOTALS = `
  CASE WHEN COUNT(o.id) = 0 THEN c.total_orders
       ELSE COUNT(o.id) FILTER (WHERE ${COUNTED_ORDER}) END AS total_orders,
  CASE WHEN COUNT(o.id) = 0 THEN c.total_spent
       ELSE COALESCE(SUM(o.total) FILTER (WHERE ${COUNTED_ORDER}), 0) END AS total_spent
`;
