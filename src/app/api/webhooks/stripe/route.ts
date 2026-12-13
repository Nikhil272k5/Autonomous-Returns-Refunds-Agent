import { NextResponse } from "next/server";
import type Stripe from "stripe";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/api";
import { stripeClient } from "@/lib/integrations/stripe/live";

/** Stripe webhooks: signature verified with the official SDK against the RAW body. */
export const POST = route(
  { rateLimit: { key: "wh-stripe", limit: 300, windowMs: 60_000 } },
  async (req, ctx) => {
    const secret = env().STRIPE_WEBHOOK_SECRET;
    const sig = req.headers.get("stripe-signature");
    if (!secret || !sig) throw new AppError("FORBIDDEN", "Missing webhook configuration or signature");
    const raw = await req.text();
    let event: Stripe.Event;
    try {
      event = stripeClient().webhooks.constructEvent(raw, sig, secret);
    } catch {
      throw new AppError("FORBIDDEN", "Invalid signature");
    }
    try {
      await db.webhookEvent.create({ data: { provider: "stripe", eventId: event.id, topic: event.type } });
    } catch {
      return NextResponse.json({ received: true, duplicate: true }); // already processed
    }

    if (event.type === "refund.updated" || event.type === "refund.created") {
      const refund = event.data.object as Stripe.Refund;
      const rec = await db.stripeRefund.findUnique({ where: { stripeRefundId: refund.id } });
      if (rec) {
        const status =
          refund.status === "succeeded"
            ? "SUCCEEDED"
            : refund.status === "failed"
              ? "FAILED"
              : refund.status === "canceled"
                ? "CANCELED"
                : refund.status === "requires_action"
                  ? "REQUIRES_ACTION"
                  : "PENDING";
        await db.stripeRefund.update({
          where: { id: rec.id },
          data: {
            status,
            failureReason: refund.failure_reason ?? null,
            rawResponseJson: JSON.parse(JSON.stringify(refund)) as Prisma.InputJsonValue,
          },
        });
        await audit({
          correlationId: ctx.correlationId,
          actor: { type: "SYSTEM", id: "stripe-webhook" },
          action: "STRIPE_WEBHOOK_REFUND_UPDATED",
          entityType: "StripeRefund",
          entityId: rec.id,
          previous: { status: rec.status },
          next: { status },
          status: status === "FAILED" ? "FAILURE" : "SUCCESS",
        });
      }
    } else if (event.type === "charge.dispute.created") {
      const dispute = event.data.object as Stripe.Dispute;
      const ch = typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id;
      const order = await db.order.findFirst({ where: { stripeChargeId: ch } });
      if (order) {
        await db.customer.update({
          where: { id: order.customerId },
          data: { chargebackCount: { increment: 1 } },
        });
        await audit({
          correlationId: ctx.correlationId,
          actor: { type: "SYSTEM", id: "stripe-webhook" },
          action: "CHARGEBACK_RECORDED",
          entityType: "Customer",
          entityId: order.customerId,
          metadata: { chargeRef: ch.slice(-6) },
        });
      }
    }
    return NextResponse.json({ received: true });
  },
);
