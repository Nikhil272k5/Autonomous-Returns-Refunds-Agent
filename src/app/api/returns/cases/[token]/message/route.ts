import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notFound } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { sanitizeUntrusted } from "@/lib/security/sanitize";
import { customerMessageSchema } from "@/lib/validation";

export const POST = route<{ token: string }>(
  { rateLimit: { key: "cust-msg", limit: 10, windowMs: 60_000 } },
  async (req, ctx, { token }) => {
    const { body } = await parseBody(req, customerMessageSchema);
    const kase = await db.refundCase.findUnique({ where: { publicTrackingToken: token } });
    if (!kase) throw notFound("Case");
    const msg = await db.customerMessage.create({
      data: {
        refundCaseId: kase.id,
        direction: "INBOUND",
        channel: "PORTAL",
        subject: "Customer reply",
        body: sanitizeUntrusted(body),
        sentAt: new Date(),
        deliveryStatus: "RECEIVED",
      },
    });
    // A customer reply to an information request puts the case back in the review queue.
    if (kase.status === "MORE_INFO_NEEDED")
      await db.refundCase.update({ where: { id: kase.id }, data: { status: "UNDER_REVIEW" } });
    await audit({
      correlationId: ctx.correlationId,
      actor: { type: "CUSTOMER", id: kase.customerId },
      action: "CUSTOMER_MESSAGE_RECEIVED",
      entityType: "RefundCase",
      entityId: kase.id,
      metadata: { messageId: msg.id },
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  },
);
