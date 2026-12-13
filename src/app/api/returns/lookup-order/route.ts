import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { shopify } from "@/lib/integrations/shopify";
import { lookupOrderSchema } from "@/lib/validation";
import { db } from "@/lib/db";

/**
 * Public. Verifies identity (order number + email) before returning ANY order detail.
 * Always returns the same generic error for "no such order" and "wrong email" (no enumeration),
 * and is aggressively rate limited.
 */
export const POST = route({ rateLimit: { key: "lookup", limit: 8, windowMs: 60_000 } }, async (req, ctx) => {
  const { orderNumber, email } = await parseBody(req, lookupOrderSchema);
  const order = await shopify().getOrderByNumber(orderNumber, email);
  if (!order) {
    await audit({
      correlationId: ctx.correlationId,
      actor: { type: "CUSTOMER", id: null },
      action: "ORDER_LOOKUP_FAILED",
      entityType: "Order",
      entityId: "unknown",
      status: "FAILURE",
      metadata: { ip: ctx.ip },
    });
    throw new AppError("NOT_FOUND", "We could not find an order matching those details");
  }
  const local = await db.order.findUnique({ where: { shopifyOrderId: order.shopifyOrderId } });
  const open = local
    ? await db.refundCase.count({
        where: { orderId: local.id, status: { notIn: ["REFUNDED", "REJECTED", "CLOSED"] } },
      })
    : 0;
  return {
    order: {
      orderNumber: order.orderNumber,
      currency: order.currency,
      orderDate: order.orderDate,
      deliveryDate: order.deliveryDate,
      fulfillmentStatus: order.fulfillmentStatus,
      totalAmount: order.totalAmount,
      openCases: open,
      items: order.items.map((i) => ({
        shopifyLineItemId: i.shopifyLineItemId,
        title: i.title,
        quantity: i.quantity,
        refundedQuantity: i.refundedQuantity,
        unitPrice: i.unitPrice,
        category: i.productCategory,
        isFinalSale: i.isFinalSale,
        isDigital: i.isDigital,
        imageUrl: i.imageUrl ?? null,
      })),
    },
  };
});
