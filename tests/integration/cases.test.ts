import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  analyzeCase,
  approveCase,
  addNote,
  assignCase,
  createCase,
  escalateCase,
  rejectCase,
  retryProcessing,
} from "@/lib/cases/service";
import { audit } from "@/lib/audit";
import { cid, makeOrder, seedWorld, type MadeOrder, type World } from "./helpers";

let w: World;
beforeAll(async () => {
  w = await seedWorld();
});

async function newCase(o: MadeOrder, over: Partial<Parameters<typeof createCase>[0]> = {}) {
  return createCase({
    orderNumber: o.orderNumber,
    email: o.email,
    requestType: "REFUND_ONLY",
    reason: "CHANGED_MIND",
    description: "Changed my mind about the colour",
    preferredResolution: "ORIGINAL_PAYMENT",
    items: [{ shopifyLineItemId: o.itemId, quantity: 1, condition: "UNOPENED" }],
    evidenceIds: [],
    correlationId: cid(),
    ...over,
  });
}
const auditFor = (entityId: string) =>
  db.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: "asc" } });

describe("case creation & order lookup", () => {
  it("creates a case for a verified order, with audit trail and customer receipt", async () => {
    const o = await makeOrder();
    const c = await newCase(o);
    expect(c.status).toBe("RECEIVED");
    expect(c.requestedAmount).toBe(5000);
    expect((await auditFor(c.id)).map((a) => a.action)).toContain("CASE_CREATED");
    expect(
      await db.customerMessage.count({ where: { refundCaseId: c.id, direction: "OUTBOUND" } }),
    ).toBeGreaterThan(0);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect((order.rawOrderDataJson as { tags: string[] }).tags).toContain("refund-requested");
  });

  it("rejects a wrong e-mail with a generic message (no order enumeration)", async () => {
    const o = await makeOrder();
    await expect(newCase(o, { email: "someone-else@example.com" })).rejects.toThrow(
      /could not find an order/i,
    );
  });

  it("rejects items that do not belong to the order and bad quantities", async () => {
    const o = await makeOrder();
    await expect(
      newCase(o, { items: [{ shopifyLineItemId: "nope", quantity: 1, condition: "UNOPENED" }] }),
    ).rejects.toThrow();
    await expect(
      newCase(o, { items: [{ shopifyLineItemId: o.itemId, quantity: 9, condition: "UNOPENED" }] }),
    ).rejects.toThrow();
  });
});

describe("AI assessment", () => {
  it("persists a recommendation tied to the policy version and pauses for human approval", async () => {
    const o = await makeOrder();
    const c = await newCase(o);
    const a = await analyzeCase({ caseId: c.id, actor: w.agent, correlationId: cid() });
    expect(a.policyId).toBe(w.policyId);
    expect(a.recommendedRefundAmount).toBeLessThanOrEqual(a.maximumRefundAmount);
    expect(
      (a.rawModelOutputJson as { recommendation: { requiresHumanApproval: boolean } }).recommendation
        .requiresHumanApproval,
    ).toBe(true);
    const after = await db.refundCase.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.status).toBe("PENDING_HUMAN_APPROVAL");
    const run = await db.workflowRun.findFirstOrThrow({ where: { refundCaseId: c.id } });
    expect(run.status).toBe("PENDING_HUMAN_APPROVAL");
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id } })).toBe(0); // nothing moved before approval
    const actions = (await auditFor(c.id)).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(["AI_ASSESSMENT_REQUESTED"]));
  });

  it("support agents may analyze, viewers may not", async () => {
    const o = await makeOrder();
    const c = await newCase(o);
    await expect(analyzeCase({ caseId: c.id, actor: w.viewer, correlationId: cid() })).rejects.toThrow();
  });

  it("recommends human review for a customer with a prior chargeback", async () => {
    const o = await makeOrder({ chargebacks: 1 });
    const c = await newCase(o);
    const a = await analyzeCase({ caseId: c.id, actor: w.agent, correlationId: cid() });
    expect(["MANUAL_REVIEW", "REJECT", "REQUEST_MORE_INFO"]).toContain(a.decision);
  });
});

describe("human approval and Stripe execution", () => {
  async function pending(opts: Parameters<typeof makeOrder>[0] = {}) {
    const o = await makeOrder(opts);
    const c = await newCase(o);
    const a = await analyzeCase({ caseId: c.id, actor: w.agent, correlationId: cid() });
    return { o, c, a };
  }

  it("refuses support agents and unconfirmed approvals, and moves no money", async () => {
    const { c } = await pending();
    await expect(
      approveCase({ caseId: c.id, user: w.agent, correlationId: cid(), confirmed: true }),
    ).rejects.toThrow(/managers and administrators/i);
    await expect(
      approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: false }),
    ).rejects.toThrow(/confirm/i);
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id } })).toBe(0);
    expect((await auditFor(c.id)).some((x) => x.action === "APPROVAL_DENIED" && x.status === "FAILURE")).toBe(
      true,
    );
  });

  it("approves once, refunds via Stripe, updates Shopify, notifies the customer and audits everything", async () => {
    const { o, c, a } = await pending();
    const r = await approveCase({
      caseId: c.id,
      user: w.manager,
      correlationId: cid(),
      confirmed: true,
      note: "Verified",
    });
    expect(r.execution.ok).toBe(true);

    const kase = await db.refundCase.findUniqueOrThrow({ where: { id: c.id } });
    expect(kase.status).toBe("REFUNDED");
    const refunds = await db.stripeRefund.findMany({ where: { refundCaseId: c.id } });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      status: "SUCCEEDED",
      amount: a.recommendedRefundAmount,
      stripePaymentIntentId: o.paymentIntentId,
    });
    expect(refunds[0].idempotencyKey).toBeTruthy();

    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(order.refundedAmount).toBe(a.recommendedRefundAmount);
    expect((order.rawOrderDataJson as { tags: string[] }).tags).toEqual(
      expect.arrayContaining(["refund-approved", "refund-issued"]),
    );
    expect(
      await db.customerMessage.count({ where: { refundCaseId: c.id, subject: { contains: "efund" } } }),
    ).toBeGreaterThan(0);

    const actions = (await auditFor(c.id)).map((x) => x.action);
    expect(actions).toEqual(
      expect.arrayContaining(["REFUND_APPROVED", "STRIPE_REFUND_REQUESTED", "CUSTOMER_EMAIL_SENT"]),
    );
    expect(
      await db.auditLog.count({ where: { entityId: o.orderId, action: "SHOPIFY_ORDER_UPDATED" } }),
    ).toBeGreaterThan(0);
    const stripeAudit = await db.auditLog.findMany({ where: { entityId: refunds[0].id } });
    expect(stripeAudit.map((x) => x.action)).toContain("STRIPE_REFUND_RESPONSE");
  });

  it("cannot refund twice: a second approval and a retry are both blocked", async () => {
    const { c } = await pending();
    await approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true });
    await expect(
      approveCase({ caseId: c.id, user: w.admin, correlationId: cid(), confirmed: true }),
    ).rejects.toThrow();
    await expect(retryProcessing({ caseId: c.id, user: w.manager, correlationId: cid() })).rejects.toThrow();
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id, status: "SUCCEEDED" } })).toBe(1);
  });

  it("concurrent approvals produce exactly one refund", async () => {
    const { c } = await pending();
    const results = await Promise.allSettled([
      approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true }),
      approveCase({ caseId: c.id, user: w.admin, correlationId: cid(), confirmed: true }),
      approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id } })).toBe(1);
    expect((await db.refundCase.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("REFUNDED");
  });

  it("caps the amount at the maximum refundable and requires a reason to modify it", async () => {
    const { c, a } = await pending();
    await expect(
      approveCase({
        caseId: c.id,
        user: w.manager,
        correlationId: cid(),
        confirmed: true,
        amount: a.maximumRefundAmount + 1,
      }),
    ).rejects.toThrow(/exceeds/i);
    await expect(
      approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true, amount: 100 }),
    ).rejects.toThrow(/reason/i);
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id } })).toBe(0);
    const r = await approveCase({
      caseId: c.id,
      user: w.manager,
      correlationId: cid(),
      confirmed: true,
      amount: 100,
      modifiedAmountReason: "Goodwill partial",
    });
    expect(r.execution.ok).toBe(true);
    const sr = await db.stripeRefund.findFirstOrThrow({ where: { refundCaseId: c.id } });
    expect(sr.amount).toBe(100);
    expect((await auditFor(c.id)).some((x) => x.action === "AMOUNT_OVERRIDE")).toBe(true);
  });

  it("a Stripe failure ends in PROCESSING_FAILED, never retries blindly, and does not mark the order refunded", async () => {
    const { o, c } = await pending({ fail: true });
    const r = await approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true });
    expect(r.execution.ok).toBe(false);
    expect((await db.refundCase.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("PROCESSING_FAILED");
    const failed = await db.stripeRefund.findMany({ where: { refundCaseId: c.id } });
    expect(failed).toHaveLength(1);
    expect(failed[0].status).toBe("FAILED");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).refundedAmount).toBe(0);
    // Safe manual retry: reuses the approval, still fails (simulated), and creates no success row.
    await expect(retryProcessing({ caseId: c.id, user: w.agent, correlationId: cid() })).rejects.toThrow();
    const retry = await retryProcessing({ caseId: c.id, user: w.manager, correlationId: cid() });
    expect(retry.ok).toBe(false);
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id, status: "SUCCEEDED" } })).toBe(0);
  });

  it("a failed refund can be retried safely once the cause is fixed, yielding a single success", async () => {
    const { o, c } = await pending({ fail: true });
    await approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true });
    // Ops fixes the payment reference (simulating a corrected charge), then retries.
    await db.order.update({
      where: { id: o.orderId },
      data: { stripePaymentIntentId: `pi_test_fixed_${o.orderId}` },
    });
    const retry = await retryProcessing({ caseId: c.id, user: w.manager, correlationId: cid() });
    expect(retry.ok).toBe(true);
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id, status: "SUCCEEDED" } })).toBe(1);
    expect((await db.refundCase.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("REFUNDED");
  });

  it("requires a note and risk acknowledgement for high-risk cases", async () => {
    const { c, a } = await pending({ chargebacks: 1, unitPrice: 150_000 });
    expect(["HIGH", "CRITICAL"]).toContain(a.riskLevel);
    await expect(
      approveCase({ caseId: c.id, user: w.admin, correlationId: cid(), confirmed: true }),
    ).rejects.toThrow(/note/i);
    await expect(
      approveCase({
        caseId: c.id,
        user: w.admin,
        correlationId: cid(),
        confirmed: true,
        note: "Reviewed order history manually",
      }),
    ).rejects.toThrow(/acknowledge/i);
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id } })).toBe(0);
  });
});

describe("other human actions", () => {
  it("reject closes the case without any Stripe call; agents cannot reject", async () => {
    const o = await makeOrder();
    const c = await newCase(o);
    await analyzeCase({ caseId: c.id, actor: w.agent, correlationId: cid() });
    await expect(
      rejectCase({ caseId: c.id, user: w.agent, correlationId: cid(), reason: "Outside policy window" }),
    ).rejects.toThrow();
    await rejectCase({
      caseId: c.id,
      user: w.manager,
      correlationId: cid(),
      reason: "Outside policy window",
    });
    expect((await db.refundCase.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("REJECTED");
    expect(await db.stripeRefund.count({ where: { refundCaseId: c.id } })).toBe(0);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect((order.rawOrderDataJson as { tags: string[] }).tags).toContain("refund-rejected");
  });

  it("escalation raises the required approver to ADMIN; managers can then no longer approve", async () => {
    const o = await makeOrder();
    const c = await newCase(o);
    await analyzeCase({ caseId: c.id, actor: w.agent, correlationId: cid() });
    await escalateCase({ caseId: c.id, user: w.agent, correlationId: cid(), reason: "Needs admin eyes" });
    await expect(
      approveCase({ caseId: c.id, user: w.manager, correlationId: cid(), confirmed: true }),
    ).rejects.toThrow(/ADMIN/);
    const r = await approveCase({ caseId: c.id, user: w.admin, correlationId: cid(), confirmed: true });
    expect(r.execution.ok).toBe(true);
  });

  it("assigns cases and stores internal notes (never visible via public tracking)", async () => {
    const o = await makeOrder();
    const c = await newCase(o);
    await assignCase({ caseIds: [c.id], assigneeId: w.agent.id, user: w.manager, correlationId: cid() });
    await addNote({ caseId: c.id, user: w.agent, body: "SECRET-INTERNAL-NOTE", correlationId: cid() });
    expect((await db.refundCase.findUniqueOrThrow({ where: { id: c.id } })).assignedUserId).toBe(w.agent.id);
    const { getPublicCase } = await import("@/lib/cases/queries");
    const pub = await getPublicCase(c.publicTrackingToken);
    expect(JSON.stringify(pub)).not.toContain("SECRET-INTERNAL-NOTE");
    expect(JSON.stringify(pub).toLowerCase()).not.toMatch(/risklevel|confidence|internalreviewernotes/);
  });
});

describe("audit log immutability", () => {
  it("the database rejects UPDATE and DELETE on audit rows", async () => {
    const row = await audit({
      correlationId: cid(),
      actor: { type: "SYSTEM" },
      action: "TEST_EVENT",
      entityType: "Test",
      entityId: "t1",
    });
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { action: "TAMPERED" } }),
    ).rejects.toThrow();
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow();
    expect((await db.auditLog.findUniqueOrThrow({ where: { id: row.id } })).action).toBe("TEST_EVENT");
  });

  it("redacts credential-looking keys", async () => {
    const row = await audit({
      correlationId: cid(),
      actor: { type: "SYSTEM" },
      action: "TEST_REDACT",
      entityType: "Test",
      entityId: "t2",
      next: { apiKey: "sk_live_x", ok: 1 },
    });
    expect(JSON.stringify(row.newValueJson)).not.toContain("sk_live_x");
  });
});
