import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { CommerceItem, CommerceOrder, ShopifyProvider } from "./types";

type DbOrder = Prisma.OrderGetPayload<{ include: { customer: true; items: true } }>;

export function dbOrderToCommerce(o: DbOrder): CommerceOrder {
  const raw = (o.rawOrderDataJson ?? {}) as { tags?: string[]; itemTags?: Record<string, string[]> };
  return {
    shopifyOrderId: o.shopifyOrderId,
    orderNumber: o.orderNumber,
    customer: {
      shopifyCustomerId: o.customer.shopifyCustomerId,
      email: o.customer.email,
      firstName: o.customer.firstName,
      lastName: o.customer.lastName,
      phone: o.customer.phone,
      country: o.customer.country,
      accountCreatedAt: o.customer.accountCreatedAt,
      totalOrders: o.customer.totalOrders,
      totalSpent: o.customer.totalSpent,
      chargebackCount: o.customer.chargebackCount,
    },
    currency: o.currency,
    totalAmount: o.totalAmount,
    subtotalAmount: o.subtotalAmount,
    taxAmount: o.taxAmount,
    shippingAmount: o.shippingAmount,
    discountAmount: o.discountAmount,
    refundedAmount: o.refundedAmount,
    financialStatus: o.financialStatus,
    fulfillmentStatus: o.fulfillmentStatus,
    shippingCountry: o.shippingCountry,
    paymentMethod: o.paymentMethod,
    stripePaymentIntentId: o.stripePaymentIntentId,
    stripeChargeId: o.stripeChargeId,
    trackingNumber: o.trackingNumber,
    carrier: o.carrier,
    orderDate: o.orderDate,
    deliveryDate: o.deliveryDate,
    tags: raw.tags ?? [],
    items: o.items.map((i): CommerceItem => ({
      shopifyLineItemId: i.shopifyLineItemId,
      productId: i.productId,
      variantId: i.variantId,
      sku: i.sku,
      title: i.title,
      quantity: i.quantity,
      fulfilledQuantity: i.fulfilledQuantity,
      refundedQuantity: i.refundedQuantity,
      unitPrice: i.unitPrice,
      totalPrice: i.totalPrice,
      productCategory: i.productCategory,
      tags: raw.itemTags?.[i.shopifyLineItemId] ?? [],
      isFinalSale: i.isFinalSale,
      isDigital: i.isDigital,
      isReturnable: i.isReturnable,
      imageUrl: i.imageUrl,
    })),
  };
}

const include = { customer: true, items: true } as const;

/** Demo-mode Shopify: the seeded database acts as the store. Same interface as the live adapter. */
export const mockShopify: ShopifyProvider = {
  mode: "mock",
  async getOrderByNumber(orderNumber, email) {
    const num = orderNumber.replace(/^#/, "").trim();
    const order = await db.order.findFirst({
      where: { orderNumber: { in: [num, `#${num}`] }, customer: { email: email.trim().toLowerCase() } },
      include,
    });
    return order ? dbOrderToCommerce(order) : null;
  },
  async getOrderById(shopifyOrderId) {
    const order = await db.order.findUnique({ where: { shopifyOrderId }, include });
    return order ? dbOrderToCommerce(order) : null;
  },
  async updateOrder(shopifyOrderId, update) {
    const order = await db.order.findUnique({ where: { shopifyOrderId } });
    if (!order) return;
    const raw = (order.rawOrderDataJson ?? {}) as { tags?: string[]; notes?: string[] };
    const tags = new Set(raw.tags ?? []);
    if (update.addTag) tags.add(update.addTag);
    const notes = [...(raw.notes ?? []), ...(update.note ? [update.note] : [])];
    await db.order.update({
      where: { shopifyOrderId },
      data: { rawOrderDataJson: { ...raw, tags: [...tags], notes } },
    });
  },
  async testConnection() {
    const count = await db.order.count();
    return {
      ok: true,
      message: `Demo mode: ${count} seeded orders available`,
      shopName: "Demo Store (mock)",
    };
  },
  async syncOrders() {
    return { synced: await db.order.count() };
  },
};
