import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/api";
import { verifyShopifyHmac } from "@/lib/security/hmac";

/**
 * Shopify webhooks (orders/updated, fulfillments/*, refunds/create, customers/update).
 * HMAC is verified over the RAW body before anything is parsed or trusted.
 */
export const POST = route(
  { rateLimit: { key: "wh-shopify", limit: 300, windowMs: 60_000 } },
  async (req, ctx) => {
    const secret = env().SHOPIFY_WEBHOOK_SECRET;
    if (!secret) throw new AppError("INTEGRATION_ERROR", "Webhook secret is not configured");
    const raw = await req.text();
    if (!verifyShopifyHmac(raw, req.headers.get("x-shopify-hmac-sha256"), secret))
      throw new AppError("FORBIDDEN", "Invalid signature");

    const topic = req.headers.get("x-shopify-topic") ?? "unknown";
    const webhookId = req.headers.get("x-shopify-webhook-id") ?? ctx.correlationId;
    try {
      await db.webhookEvent.create({ data: { provider: "shopify", eventId: webhookId, topic } });
    } catch {
      return NextResponse.json({ received: true, duplicate: true });
    }

    const payload = JSON.parse(raw) as {
      id?: number | string;
      order_id?: number | string;
      total_price?: string;
      financial_status?: string;
      fulfillment_status?: string | null;
    };
    const orderId = String(topic.startsWith("orders/") ? payload.id : (payload.order_id ?? ""));
    if (orderId && topic === "orders/updated") {
      await db.order.updateMany({
        where: { shopifyOrderId: orderId },
        data: {
          financialStatus: payload.financial_status ?? undefined,
          fulfillmentStatus: payload.fulfillment_status ?? undefined,
        },
      });
    }
    await audit({
      correlationId: ctx.correlationId,
      actor: { type: "SYSTEM", id: "shopify-webhook" },
      action: "SHOPIFY_WEBHOOK_RECEIVED",
      entityType: "Order",
      entityId: orderId || "n/a",
      metadata: { topic },
    });
    return NextResponse.json({ received: true });
  },
);
