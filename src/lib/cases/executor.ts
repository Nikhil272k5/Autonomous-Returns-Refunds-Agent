import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { canApproveAmount } from "@/lib/auth/permissions";
import { emailProvider } from "@/lib/integrations/email";
import { notifySlack } from "@/lib/integrations/slack";
import { shopify } from "@/lib/integrations/shopify";
import { stripe, StripeProviderError } from "@/lib/integrations/stripe";
import { policyRulesSchema } from "@/lib/policy-engine/rules";
import { assertRefundable } from "@/lib/refund-engine/calculate";
import { escapeHtml } from "@/lib/security/sanitize";
import { formatMoney } from "@/lib/utils";

export interface ExecutionResult {
  ok: boolean;
  stripeRefundId?: string;
  amount?: number;
  error?: string;
  alreadyProcessed?: boolean;
}

const EXECUTABLE_ACTIONS = ["APPROVE", "PARTIAL_APPROVE", "MODIFY_AMOUNT"] as const;
const sys = (workflowRunId?: string) => ({ type: "SYSTEM" as const, id: workflowRunId ?? "refund-executor" });

/**
 * THE ONLY code path that moves money. It is reachable exclusively from:
 *   (a) the LangGraph `execute_approved_action` node after a human resumed the interrupt, or
 *   (b) the retry endpoint, which requires an authorized human.
 * It never trusts caller-supplied amounts: everything is re-derived from the persisted Approval row.
 */
export async function executeApprovedRefund(args: {
  caseId: string;
  approvalId: string;
  correlationId: string;
  workflowRunId?: string;
}): Promise<ExecutionResult> {
  const { caseId, approvalId, correlationId } = args;
  const actor = sys(args.workflowRunId);

  const approval = await db.approval.findUnique({
    where: { id: approvalId },
    include: { approver: true, assessment: { include: { policy: true } } },
  });
  const kase = await db.refundCase.findUnique({
    where: { id: caseId },
    include: { order: true, customer: true },
  });
  if (!approval || !kase || approval.refundCaseId !== caseId)
    return fail("Approval record not found for case");
  if (
    !EXECUTABLE_ACTIONS.includes(approval.action as (typeof EXECUTABLE_ACTIONS)[number]) ||
    !approval.confirmedAt ||
    !approval.approvedAmount
  )
    return fail("Approval is not an executable, confirmed approval");
  if (!approval.approver.isActive) return fail("Approver account is inactive");

  // Re-verify the approver's authority against the policy thresholds at execution time.
  const thresholds = approval.assessment?.policy
    ? (() => {
        const r = policyRulesSchema.parse(approval.assessment!.policy.structuredRulesJson);
        return { managerAbove: r.managerApprovalAboveCents, adminAbove: r.adminApprovalAboveCents };
      })()
    : undefined;
  if (!canApproveAmount(approval.approver.role, approval.approvedAmount, thresholds))
    return fail("Approver is not authorized for this refund amount");

  // Already completed? Return the recorded result (never create a second refund).
  const succeeded = await db.stripeRefund.findFirst({ where: { refundCaseId: caseId, status: "SUCCEEDED" } });

  // Atomic claim: only one executor may move the case into REFUND_PROCESSING.
  const claim = await db.refundCase.updateMany({
    where: { id: caseId, status: { in: ["APPROVED", "PROCESSING_FAILED"] } },
    data: { status: "REFUND_PROCESSING", failureReason: null },
  });
  if (claim.count === 0) {
    if (succeeded)
      return {
        ok: true,
        stripeRefundId: succeeded.stripeRefundId ?? undefined,
        amount: succeeded.amount,
        alreadyProcessed: true,
      };
    return fail(`Case is in status ${kase.status} and cannot be processed`);
  }
  await audit({
    correlationId,
    actor,
    action: "STRIPE_REFUND_REQUESTED",
    entityType: "RefundCase",
    entityId: caseId,
    previous: { status: kase.status },
    next: { status: "REFUND_PROCESSING", amount: approval.approvedAmount, approvalId },
  });

  let refundRecord = succeeded;
  try {
    if (!refundRecord) {
      if (env().STRIPE_MODE === "test" && !env().STRIPE_REFUNDS_ENABLED)
        throw new StripeProviderError(
          "Stripe refund execution is disabled (set STRIPE_REFUNDS_ENABLED=true to allow sandbox refunds)",
          "refunds_disabled",
        );

      // Revalidate order + payment state immediately before moving money.
      const order = await shopify().getOrderById(kase.order.shopifyOrderId);
      if (!order) throw new StripeProviderError("Order no longer exists in Shopify", "order_missing");
      const piId = kase.order.stripePaymentIntentId;
      if (!piId) throw new StripeProviderError("Order has no Stripe payment reference", "no_payment");
      const payment = await stripe().getPayment(piId);
      if (!payment.refundable)
        throw new StripeProviderError("Payment is no longer refundable", "not_refundable");
      const dbRefunded = await db.stripeRefund.aggregate({
        _sum: { amount: true },
        where: { stripePaymentIntentId: piId, status: "SUCCEEDED" },
      });
      const alreadyRefunded = Math.max(
        payment.amountRefunded,
        order.refundedAmount,
        dbRefunded._sum.amount ?? 0,
      );
      assertRefundable(approval.approvedAmount, payment.amount - alreadyRefunded);

      // Reuse a PENDING key (unknown outcome, e.g. timeout) so Stripe de-duplicates; new key only after a definite failure.
      const prior = await db.stripeRefund.findMany({
        where: { refundCaseId: caseId },
        orderBy: { createdAt: "asc" },
      });
      const pending = prior.find((p) => p.status === "PENDING");
      const idempotencyKey =
        pending?.idempotencyKey ??
        `refund:${caseId}:${approvalId}:${prior.filter((p) => p.status === "FAILED").length + 1}`;
      const record =
        pending ??
        (await db.stripeRefund.create({
          data: {
            refundCaseId: caseId,
            stripePaymentIntentId: piId,
            stripeChargeId: payment.chargeId,
            amount: approval.approvedAmount,
            currency: kase.currency,
            idempotencyKey,
            status: "PENDING",
          },
        }));

      try {
        const res = await stripe().createRefund({
          paymentIntentId: piId,
          amount: approval.approvedAmount,
          idempotencyKey,
          metadata: { caseId, caseNumber: kase.caseNumber, approvalId },
        });
        const ok = res.status === "succeeded" || res.status === "pending";
        refundRecord = await db.stripeRefund.update({
          where: { id: record.id },
          data: {
            stripeRefundId: res.id,
            status:
              res.status === "succeeded"
                ? "SUCCEEDED"
                : res.status === "pending"
                  ? "PENDING"
                  : res.status === "requires_action"
                    ? "REQUIRES_ACTION"
                    : res.status === "canceled"
                      ? "CANCELED"
                      : "FAILED",
            failureReason: res.failureReason ?? null,
            rawResponseJson: res.raw as Prisma.InputJsonValue,
          },
        });
        await audit({
          correlationId,
          actor,
          action: "STRIPE_REFUND_RESPONSE",
          entityType: "StripeRefund",
          entityId: record.id,
          next: { stripeRefundId: res.id, status: res.status, amount: res.amount },
          status: ok ? "SUCCESS" : "FAILURE",
        });
        if (!ok)
          throw new StripeProviderError(
            res.failureReason ?? `Stripe refund ${res.status}`,
            "refund_not_succeeded",
          );
      } catch (e) {
        // Definite provider error (no ambiguous timeout): mark FAILED so a retry gets a fresh key.
        if (e instanceof StripeProviderError) {
          await db.stripeRefund.update({
            where: { id: record.id },
            data: {
              status: "FAILED",
              failureReason: e.message.slice(0, 400),
              rawResponseJson: (e.raw ?? { code: e.code }) as Prisma.InputJsonValue,
            },
          });
        }
        throw e;
      }
    }

    // ---- Stripe succeeded (or already had). Persist financial state in one transaction. ----
    if (refundRecord.status === "SUCCEEDED") {
      await db.$transaction(async (tx) => {
        const alreadyApplied = await tx.auditLog.count({
          where: { action: "ORDER_REFUND_APPLIED", entityId: refundRecord!.id },
        });
        if (alreadyApplied === 0) {
          const o = await tx.order.findUniqueOrThrow({ where: { id: kase.orderId } });
          const newRefunded = o.refundedAmount + refundRecord!.amount;
          await tx.order.update({
            where: { id: o.id },
            data: {
              refundedAmount: newRefunded,
              financialStatus: newRefunded >= o.totalAmount ? "refunded" : "partially_refunded",
            },
          });
          const items = await tx.refundCaseItem.findMany({ where: { refundCaseId: caseId } });
          for (const it of items)
            await tx.orderItem.update({
              where: { id: it.orderItemId },
              data: { refundedQuantity: { increment: it.requestedQuantity } },
            });
          await audit(
            {
              correlationId,
              actor,
              action: "ORDER_REFUND_APPLIED",
              entityType: "StripeRefund",
              entityId: refundRecord!.id,
              next: { refundedTotal: newRefunded },
            },
            tx,
          );
        }
        await tx.refundCase.update({
          where: { id: caseId },
          data: { status: "REFUNDED", resolvedAt: new Date(), failureReason: null },
        });
        await audit(
          {
            correlationId,
            actor,
            action: "CASE_STATUS_CHANGED",
            entityType: "RefundCase",
            entityId: caseId,
            previous: { status: "REFUND_PROCESSING" },
            next: { status: "REFUNDED" },
          },
          tx,
        );
      });
    }

    // ---- Shopify + customer communication. Failure here is surfaced (no blind retry of Stripe). ----
    try {
      await shopify().updateOrder(kase.order.shopifyOrderId, {
        addTag: "refund-issued",
        note: `Refund ${formatMoney(refundRecord.amount, kase.currency)} issued for case ${kase.caseNumber}`,
      });
      await audit({
        correlationId,
        actor,
        action: "SHOPIFY_ORDER_UPDATED",
        entityType: "Order",
        entityId: kase.orderId,
        next: { tag: "refund-issued" },
      });
    } catch (e) {
      const msg = `Refund issued in Stripe but Shopify update failed: ${e instanceof Error ? e.message : "error"}`;
      await audit({
        correlationId,
        actor,
        action: "SHOPIFY_ORDER_UPDATED",
        entityType: "Order",
        entityId: kase.orderId,
        status: "FAILURE",
        metadata: { error: msg },
      });
      return await markFailed(caseId, correlationId, actor, msg, refundRecord.stripeRefundId ?? undefined);
    }
    await notifyCustomerOfDecision({ caseId, kind: "REFUNDED", amount: refundRecord.amount, correlationId });
    return {
      ok: true,
      stripeRefundId: refundRecord.stripeRefundId ?? undefined,
      amount: refundRecord.amount,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown execution error";
    return await markFailed(caseId, correlationId, actor, msg);
  }

  function fail(error: string): ExecutionResult {
    void audit({
      correlationId,
      actor,
      action: "REFUND_EXECUTION_REJECTED",
      entityType: "RefundCase",
      entityId: caseId,
      status: "FAILURE",
      metadata: { error },
    });
    return { ok: false, error };
  }
}

async function markFailed(
  caseId: string,
  correlationId: string,
  actor: ReturnType<typeof sys>,
  message: string,
  stripeRefundId?: string,
): Promise<ExecutionResult> {
  const safe = message.slice(0, 500);
  const kase = await db.refundCase.update({
    where: { id: caseId },
    data: { status: "PROCESSING_FAILED", failureReason: safe },
    include: { assignedUser: true },
  });
  await audit({
    correlationId,
    actor,
    action: "REFUND_PROCESSING_FAILED",
    entityType: "RefundCase",
    entityId: caseId,
    next: { status: "PROCESSING_FAILED" },
    status: "FAILURE",
    metadata: { error: safe },
  });
  // Notify the assigned manager (Slack, if configured). No PII: case number only.
  await notifySlack(
    `:warning: Refund processing failed for case ${kase.caseNumber}. Review: ${env().APP_URL}/dashboard/cases/${caseId}`,
  );
  return { ok: false, error: safe, stripeRefundId };
}

type NotifyKind = "REFUNDED" | "REJECTED" | "MORE_INFO" | "RECEIVED";

const COPY: Record<
  NotifyKind,
  {
    subject: (n: string) => string;
    body: (a: { first: string; amount?: string; extra?: string | null }) => string;
  }
> = {
  REFUNDED: {
    subject: (n) => `Your refund for ${n} has been issued`,
    body: ({ first, amount }) =>
      `Hi ${first},\n\nGood news: your refund of ${amount} has been issued to your original payment method. Depending on your bank it can take 5–10 business days to appear.\n\nThank you for your patience.`,
  },
  REJECTED: {
    subject: (n) => `Update on your return request ${n}`,
    body: ({ first, extra }) =>
      `Hi ${first},\n\n${extra ?? "After reviewing your request we are unable to approve it under our returns policy."}\n\nIf you have additional information, just reply to this message and we will take another look.`,
  },
  MORE_INFO: {
    subject: (n) => `We need a little more information for ${n}`,
    body: ({ first, extra }) =>
      `Hi ${first},\n\n${extra ?? "Could you please send us a bit more information so we can continue reviewing your request?"}`,
  },
  RECEIVED: {
    subject: (n) => `We received your return request ${n}`,
    body: ({ first }) =>
      `Hi ${first},\n\nThanks for contacting us. We've received your request and will update you as soon as it has been reviewed.`,
  },
};

/** Customer-facing communication only: never includes AI reasoning, risk data or internal notes. */
export async function notifyCustomerOfDecision(args: {
  caseId: string;
  kind: NotifyKind;
  body?: string | null;
  amount?: number;
  correlationId: string;
}) {
  const kase = await db.refundCase.findUniqueOrThrow({
    where: { id: args.caseId },
    include: { customer: true },
  });
  const copy = COPY[args.kind];
  const link = `${env().APP_URL}/returns/track/${kase.publicTrackingToken}`;
  const text = `${copy.body({ first: kase.customer.firstName, amount: args.amount !== undefined ? formatMoney(args.amount, kase.currency) : undefined, extra: args.body })}\n\nTrack your request: ${link}\n\n— ReturnFlow AI`;
  const subject = copy.subject(kase.caseNumber);
  const msg = await db.customerMessage.create({
    data: {
      refundCaseId: kase.id,
      channel: "EMAIL",
      direction: "OUTBOUND",
      subject,
      body: text,
      deliveryStatus: "PENDING",
    },
  });
  try {
    await emailProvider().send({
      to: kase.customer.email,
      subject,
      text,
      html: `<div style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(text)}</div>`,
    });
    await db.customerMessage.update({
      where: { id: msg.id },
      data: { deliveryStatus: "SENT", sentAt: new Date() },
    });
    await audit({
      correlationId: args.correlationId,
      actor: { type: "SYSTEM", id: "notifier" },
      action: "CUSTOMER_EMAIL_SENT",
      entityType: "RefundCase",
      entityId: kase.id,
      metadata: { kind: args.kind, provider: emailProvider().name },
    });
  } catch (e) {
    await db.customerMessage.update({ where: { id: msg.id }, data: { deliveryStatus: "FAILED" } });
    await audit({
      correlationId: args.correlationId,
      actor: { type: "SYSTEM", id: "notifier" },
      action: "CUSTOMER_EMAIL_SENT",
      entityType: "RefundCase",
      entityId: kase.id,
      status: "FAILURE",
      metadata: { kind: args.kind, error: e instanceof Error ? e.message.slice(0, 120) : "error" },
    });
  }
}
