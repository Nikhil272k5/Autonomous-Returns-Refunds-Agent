import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import type { CommerceItem, CommerceOrder, ShopifyProvider } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
const toCents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);

async function shopifyFetch(path: string, init?: RequestInit): Promise<any> {
  const e = env();
  if (!e.SHOPIFY_STORE_DOMAIN || !e.SHOPIFY_ADMIN_ACCESS_TOKEN)
    throw new AppError("INTEGRATION_ERROR", "Shopify credentials are not configured");
  const res = await fetch(`https://${e.SHOPIFY_STORE_DOMAIN}/admin/api/${e.SHOPIFY_API_VERSION}/${path}`, {
    ...init,
    headers: {
      "X-Shopify-Access-Token": e.SHOPIFY_ADMIN_ACCESS_TOKEN,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new AppError("INTEGRATION_ERROR", `Shopify API responded ${res.status}`);
  return res.json();
}

/** Map a Shopify REST order to the normalized shape. Stripe ids come from order note_attributes. */
export function mapShopifyOrder(o: any, customerOrders = { count: 1, spent: 0 }): CommerceOrder {
  const attr = (name: string) => (o.note_attributes ?? []).find((a: any) => a.name === name)?.value ?? null;
  const fulfillment = (o.fulfillments ?? [])[0];
  const refunds = o.refunds ?? [];
  const refundedByLine: Record<string, number> = {};
  for (const r of refunds)
    for (const li of r.refund_line_items ?? [])
      refundedByLine[li.line_item_id] = (refundedByLine[li.line_item_id] ?? 0) + li.quantity;
  const refundedAmount = refunds.reduce(
    (s: number, r: any) =>
      s + (r.transactions ?? []).reduce((t: number, tx: any) => t + toCents(tx.amount), 0),
    0,
  );
  const tags = String(o.tags ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    shopifyOrderId: String(o.id),
    orderNumber: String(o.order_number ?? o.name).replace("#", ""),
    customer: {
      shopifyCustomerId: String(o.customer?.id ?? "unknown"),
      email: String(o.email ?? o.customer?.email).toLowerCase(),
      firstName: o.customer?.first_name ?? "",
      lastName: o.customer?.last_name ?? "",
      phone: o.customer?.phone ?? null,
      country: o.shipping_address?.country_code ?? "US",
      accountCreatedAt: new Date(o.customer?.created_at ?? o.created_at),
      totalOrders: o.customer?.orders_count ?? customerOrders.count,
      totalSpent: toCents(o.customer?.total_spent ?? customerOrders.spent),
      chargebackCount: Number(attr("chargeback_count") ?? 0),
    },
    currency: o.currency,
    totalAmount: toCents(o.total_price),
    subtotalAmount: toCents(o.subtotal_price) + toCents(o.total_discounts),
    taxAmount: toCents(o.total_tax),
    shippingAmount: toCents(o.total_shipping_price_set?.shop_money?.amount),
    discountAmount: toCents(o.total_discounts),
    refundedAmount,
    financialStatus: o.financial_status ?? "unknown",
    fulfillmentStatus: o.fulfillment_status ?? "unfulfilled",
    shippingCountry: o.shipping_address?.country_code ?? "US",
    paymentMethod: (o.payment_gateway_names ?? [])[0] ?? "card",
    stripePaymentIntentId: attr("stripe_payment_intent_id"),
    stripeChargeId: attr("stripe_charge_id"),
    trackingNumber: fulfillment?.tracking_number ?? null,
    carrier: fulfillment?.tracking_company ?? null,
    orderDate: new Date(o.created_at),
    deliveryDate: fulfillment?.shipment_status === "delivered" ? new Date(fulfillment.updated_at) : null,
    tags,
    items: (o.line_items ?? []).map((li: any): CommerceItem => ({
      shopifyLineItemId: String(li.id),
      productId: String(li.product_id),
      variantId: String(li.variant_id),
      sku: li.sku ?? "",
      title: li.title,
      quantity: li.quantity,
      fulfilledQuantity: li.quantity - (li.fulfillable_quantity ?? 0),
      refundedQuantity: refundedByLine[li.id] ?? 0,
      unitPrice: toCents(li.price),
      totalPrice: toCents(li.price) * li.quantity,
      productCategory: li.product_type || "General",
      tags: [],
      isFinalSale: false, // TODO(external): derive from product tags/metafield (e.g. tag "final-sale") in your store
      isDigital: li.requires_shipping === false,
      isReturnable: true,
    })),
  };
}

export const liveShopify: ShopifyProvider = {
  mode: "live",
  async getOrderByNumber(orderNumber, email) {
    const num = orderNumber.replace(/^#/, "").trim();
    const data = await shopifyFetch(`orders.json?name=%23${encodeURIComponent(num)}&status=any`);
    const order = (data.orders ?? [])[0];
    if (!order || String(order.email ?? "").toLowerCase() !== email.trim().toLowerCase()) return null;
    return mapShopifyOrder(order);
  },
  async getOrderById(id) {
    const data = await shopifyFetch(`orders/${encodeURIComponent(id)}.json`);
    return data.order ? mapShopifyOrder(data.order) : null;
  },
  async updateOrder(id, update) {
    const data = await shopifyFetch(`orders/${encodeURIComponent(id)}.json`);
    const existing = String(data.order?.tags ?? "")
      .split(",")
      .map((t: string) => t.trim())
      .filter(Boolean);
    const tags = update.addTag ? [...new Set([...existing, update.addTag])] : existing;
    const note = update.note
      ? `${data.order?.note ? data.order.note + "\n" : ""}${update.note}`
      : data.order?.note;
    await shopifyFetch(`orders/${encodeURIComponent(id)}.json`, {
      method: "PUT",
      body: JSON.stringify({ order: { id, tags: tags.join(", "), note } }),
    });
  },
  async testConnection() {
    const data = await shopifyFetch("shop.json");
    return { ok: true, message: "Connected to Shopify Admin API", shopName: data.shop?.name };
  },
  async syncOrders() {
    const data = await shopifyFetch("orders/count.json?status=any");
    // TODO(external): page through orders and upsert into the local mirror for analytics.
    return { synced: Number(data.count ?? 0) };
  },
};
