import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { AppError, forbidden, invalidState, notFound } from "@/lib/errors";
import { can, canApproveAmount, type Role } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { policyRulesSchema } from "@/lib/policy-engine/rules";
import { shopify, type CommerceOrder } from "@/lib/integrations/shopify";
import { sanitizeUntrusted } from "@/lib/security/sanitize";
import { isThreadPaused, resumeRefundWorkflow, startRefundWorkflow } from "@/lib/agent/graph";
import type { HumanDecision } from "@/lib/agent/schemas";
import { executeApprovedRefund, notifyCustomerOfDecision, type ExecutionResult } from "./executor";

const TERMINAL = ["REFUNDED", "REJECTED", "CLOSED"] as const;
const userActor = (u: SessionUser) => ({ type: "USER" as const, id: u.id });

export function newCaseNumber() {
  return `RF-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
}
export const newPublicToken = () => randomBytes(24).toString("base64url");

/** Mirror a Shopify order locally (needed in live mode; a no-op update in demo mode). */
export async function mirrorOrder(o: CommerceOrder) {
  const customer = await db.customer.upsert({
    where: { shopifyCustomerId: o.customer.shopifyCustomerId },
    update: { totalOrders: o.customer.totalOrders, totalSpent: o.customer.totalSpent },
    create: {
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
  });
  const data = {
    orderNumber: o.orderNumber,
    customerId: customer.id,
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
    rawOrderDataJson: { tags: o.tags } as Prisma.InputJsonValue,
  };
  const order = await db.order.upsert({
    where: { shopifyOrderId: o.shopifyOrderId },
    update: data,
    create: { shopifyOrderId: o.shopifyOrderId, ...data },
  });
  for (const i of o.items) {
    const d = {
      orderId: order.id,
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
      isFinalSale: i.isFinalSale,
      isDigital: i.isDigital,
      isReturnable: i.isReturnable,
      imageUrl: i.imageUrl ?? null,
    };
    await db.orderItem.upsert({
      where: { shopifyLineItemId: i.shopifyLineItemId },
      update: d,
      create: { shopifyLineItemId: i.shopifyLineItemId, ...d },
    });
  }
  return db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true, customer: true } });
}

// ------------------------------------------------------------------------------------------------
export interface CreateCaseInput {
  orderNumber: string;
  email: string;
  requestType: Prisma.RefundCaseCreateInput["requestType"];
  reason: Prisma.RefundCaseCreateInput["reason"];
  description?: string;
  preferredResolution: string;
  items: {
    shopifyLineItemId: string;
    quantity: number;
    condition: "UNOPENED" | "OPENED" | "USED" | "DAMAGED" | "DEFECTIVE";
  }[];
  evidenceIds: string[];
  correlationId: string;
}

export async function createCase(input: CreateCaseInput) {
  const commerce = await shopify().getOrderByNumber(input.orderNumber, input.email);
  // Generic message: do not reveal whether the order number or the e-mail was wrong.
  if (!commerce) throw new AppError("NOT_FOUND", "We could not find an order matching those details");
  const order = await mirrorOrder(commerce);

  const lines = input.items.map((req) => {
    const item = order.items.find((i) => i.shopifyLineItemId === req.shopifyLineItemId);
    if (!item) throw new AppError("VALIDATION_ERROR", "Selected item does not belong to this order");
    if (req.quantity < 1 || req.quantity > item.quantity)
      throw new AppError("VALIDATION_ERROR", `Invalid quantity for ${item.title}`);
    return { item, req };
  });
  const requestedAmount = lines.reduce((s, l) => s + l.item.unitPrice * l.req.quantity, 0);

  // Evidence must be unattached files uploaded in this session flow.
  const evidence = input.evidenceIds.length
    ? await db.evidenceAttachment.findMany({ where: { id: { in: input.evidenceIds }, refundCaseId: null } })
    : [];
  if (evidence.length !== input.evidenceIds.length)
    throw new AppError("VALIDATION_ERROR", "One or more evidence files are invalid");

  const created = await db.$transaction(async (tx) => {
    const c = await tx.refundCase.create({
      data: {
        publicTrackingToken: newPublicToken(),
        caseNumber: newCaseNumber(),
        customerId: order.customerId,
        orderId: order.id,
        requestType: input.requestType,
        reason: input.reason,
        customerDescription: sanitizeUntrusted(input.description) || null,
        preferredResolution: input.preferredResolution,
        requestedAmount,
        currency: order.currency,
        items: {
          create: lines.map((l) => ({
            orderItemId: l.item.id,
            requestedQuantity: l.req.quantity,
            itemCondition: l.req.condition,
            requestedResolution: input.requestType === "EXCHANGE" ? "EXCHANGE" : "REFUND",
          })),
        },
      },
    });
    if (evidence.length)
      await tx.evidenceAttachment.updateMany({
        where: { id: { in: evidence.map((e) => e.id) } },
        data: { refundCaseId: c.id },
      });
    await tx.customer.update({
      where: { id: order.customerId },
      data: { refundRequestCount: { increment: 1 } },
    });
    await audit(
      {
        correlationId: input.correlationId,
        actor: { type: "CUSTOMER", id: order.customerId },
        action: "CASE_CREATED",
        entityType: "RefundCase",
        entityId: c.id,
        next: { caseNumber: c.caseNumber, requestType: c.requestType, reason: c.reason, requestedAmount },
      },
      tx,
    );
    return c;
  });

  await notifyCustomerOfDecision({
    caseId: created.id,
    kind: "RECEIVED",
    correlationId: input.correlationId,
  }).catch(() => undefined);
  await shopify()
    .updateOrder(order.shopifyOrderId, { addTag: "refund-requested" })
    .catch(() => undefined);
  return created;
}

// ------------------------------------------------------------------------------------------------
export async function analyzeCase(args: {
  caseId: string;
  actor: SessionUser | null;
  correlationId: string;
}) {
  const { caseId, correlationId } = args;
  if (args.actor && !can(args.actor.role, "case:analyze")) throw forbidden();
  const kase = await db.refundCase.findUnique({ where: { id: caseId } });
  if (!kase) throw notFound("Case");

  // Atomic claim prevents two concurrent analyses of the same case.
  const claim = await db.refundCase.updateMany({
    where: {
      id: caseId,
      status: { in: ["RECEIVED", "UNDER_REVIEW", "MORE_INFO_NEEDED", "PENDING_HUMAN_APPROVAL"] },
    },
    data: { status: "UNDER_REVIEW" },
  });
  if (claim.count === 0) throw invalidState(`Case in status ${kase.status} cannot be (re-)assessed`);

  // Supersede any older paused run so only the latest recommendation can be actioned.
  await db.workflowRun.updateMany({
    where: { refundCaseId: caseId, status: { in: ["RUNNING", "PENDING_HUMAN_APPROVAL"] } },
    data: { status: "FAILED", errorMessage: "Superseded by re-run", finishedAt: new Date() },
  });
  const run = await db.workflowRun.create({
    data: { refundCaseId: caseId, threadId: `case-${caseId}-${randomUUID()}` },
  });
  await audit({
    correlationId,
    actor: args.actor ? userActor(args.actor) : { type: "SYSTEM", id: "auto-analysis" },
    action: "AI_ASSESSMENT_REQUESTED",
    entityType: "RefundCase",
    entityId: caseId,
    metadata: { workflowRunId: run.id },
  });

  try {
    await startRefundWorkflow({ caseId, correlationId, workflowRunId: run.id, threadId: run.threadId });
  } catch (err) {
    await db.workflowRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        errorMessage: err instanceof Error ? err.message.slice(0, 400) : "error",
        finishedAt: new Date(),
      },
    });
    await audit({
      correlationId,
      actor: { type: "AI_AGENT", id: run.id },
      action: "AI_ASSESSMENT_COMPLETED",
      entityType: "RefundCase",
      entityId: caseId,
      status: "FAILURE",
      metadata: { error: err instanceof Error ? err.message.slice(0, 200) : "error" },
    });
    throw new AppError("INTERNAL_ERROR", "The AI assessment could not be completed. Please try again.");
  }
  return db.agentAssessment.findFirstOrThrow({ where: { refundCaseId: caseId, workflowRunId: run.id } });
}

// ------------------------------------------------------------------------------------------------
export interface ApproveInput {
  caseId: string;
  user: SessionUser;
  correlationId: string;
  /** Final amount to refund in minor units. Defaults to the AI-recommended amount. */
  amount?: number;
  modifiedAmountReason?: string;
  note?: string;
  confirmed: boolean;
  riskAcknowledged?: boolean;
  partial?: boolean;
}

async function getThresholds(policyId: string) {
  const p = await db.policy.findUniqueOrThrow({ where: { id: policyId } });
  const r = policyRulesSchema.parse(p.structuredRulesJson);
  return { managerAbove: r.managerApprovalAboveCents, adminAbove: r.adminApprovalAboveCents };
}

export async function approveCase(
  input: ApproveInput,
): Promise<{ approvalId: string; execution: ExecutionResult }> {
  const { caseId, user, correlationId } = input;
  if (!can(user.role, "refund:approve")) {
    await audit({
      correlationId,
      actor: userActor(user),
      action: "APPROVAL_DENIED",
      entityType: "RefundCase",
      entityId: caseId,
      status: "FAILURE",
      metadata: { reason: "role", role: user.role },
    });
    throw forbidden("Only managers and administrators can approve refunds");
  }
  if (!input.confirmed)
    throw new AppError(
      "VALIDATION_ERROR",
      "You must confirm that you reviewed this refund and authorize processing",
    );

  const kase = await db.refundCase.findUnique({ where: { id: caseId }, include: { order: true } });
  if (!kase) throw notFound("Case");
  if (kase.status !== "PENDING_HUMAN_APPROVAL")
    throw invalidState(`Case is ${kase.status}; only cases pending human approval can be approved`);
  const assessment = await db.agentAssessment.findFirst({
    where: { refundCaseId: caseId },
    orderBy: { createdAt: "desc" },
  });
  if (!assessment) throw invalidState("Run the AI assessment before approving");
  if (!kase.order.stripePaymentIntentId) throw invalidState("Order has no Stripe payment reference");

  const amount = input.amount ?? assessment.recommendedRefundAmount;
  if (!Number.isInteger(amount) || amount <= 0)
    throw new AppError("VALIDATION_ERROR", "Refund amount must be greater than zero");
  if (amount > assessment.maximumRefundAmount)
    throw new AppError("VALIDATION_ERROR", "Refund amount exceeds the maximum refundable amount");

  const thresholds = await getThresholds(assessment.policyId);
  if (!canApproveAmount(user.role as Role, amount, thresholds)) {
    await audit({
      correlationId,
      actor: userActor(user),
      action: "APPROVAL_DENIED",
      entityType: "RefundCase",
      entityId: caseId,
      status: "FAILURE",
      metadata: { reason: "amount_tier", amount },
    });
    throw forbidden("Refunds above the administrator threshold require an ADMIN approver");
  }
  if (kase.requiredApproverRole === "ADMIN" && user.role !== "ADMIN")
    throw forbidden("This case was escalated and requires an ADMIN approver");

  const modified = amount !== assessment.recommendedRefundAmount;
  if (modified && !(input.modifiedAmountReason ?? "").trim())
    throw new AppError("VALIDATION_ERROR", "A reason is required when changing the recommended amount");
  const overridesAi = !["APPROVE", "PARTIAL_APPROVE", "RETURN_REQUIRED"].includes(assessment.decision);
  const risky = assessment.riskLevel === "HIGH" || assessment.riskLevel === "CRITICAL";
  if ((overridesAi || risky) && (input.note ?? "").trim().length < 10)
    throw new AppError(
      "VALIDATION_ERROR",
      risky
        ? "High-risk cases require an approval note of at least 10 characters"
        : "Approving against the AI recommendation requires an approval note",
    );
  if (risky && !input.riskAcknowledged)
    throw new AppError("VALIDATION_ERROR", "You must acknowledge the elevated risk level before approving");
  if (env().APPROVAL_NOTE_REQUIRED && !(input.note ?? "").trim())
    throw new AppError("VALIDATION_ERROR", "An approval note is required by organization settings");

  const action = modified
    ? "MODIFY_AMOUNT"
    : input.partial || assessment.decision === "PARTIAL_APPROVE"
      ? "PARTIAL_APPROVE"
      : "APPROVE";

  // Atomic state transition: exactly one approval can win.
  const approval = await db.$transaction(async (tx) => {
    const claim = await tx.refundCase.updateMany({
      where: { id: caseId, status: "PENDING_HUMAN_APPROVAL" },
      data: { status: "APPROVED" },
    });
    if (claim.count === 0) throw invalidState("Case was already actioned by someone else");
    const a = await tx.approval.create({
      data: {
        refundCaseId: caseId,
        assessmentId: assessment.id,
        approverId: user.id,
        action,
        approvedAmount: amount,
        modifiedAmountReason: input.modifiedAmountReason ?? null,
        approvalNote: input.note ?? null,
        confirmedAt: new Date(),
      },
    });
    await audit(
      {
        correlationId,
        actor: userActor(user),
        action: "REFUND_APPROVED",
        entityType: "RefundCase",
        entityId: caseId,
        previous: { status: "PENDING_HUMAN_APPROVAL", recommendedAmount: assessment.recommendedRefundAmount },
        next: { status: "APPROVED", approvedAmount: amount, action, approvalId: a.id },
      },
      tx,
    );
    if (modified)
      await audit(
        {
          correlationId,
          actor: userActor(user),
          action: "AMOUNT_OVERRIDE",
          entityType: "RefundCase",
          entityId: caseId,
          previous: { amount: assessment.recommendedRefundAmount },
          next: { amount, reason: input.modifiedAmountReason },
        },
        tx,
      );
    return a;
  });
  await shopify()
    .updateOrder(kase.order.shopifyOrderId, { addTag: "refund-approved" })
    .catch(() => undefined);

  const execution = await processApproval(caseId, approval.id, correlationId, user);
  return { approvalId: approval.id, execution };
}

/** Resume the paused LangGraph run if one exists; otherwise (retry paths) run the executor directly. */
export async function processApproval(
  caseId: string,
  approvalId: string,
  correlationId: string,
  user: SessionUser | null,
): Promise<ExecutionResult> {
  const run = await db.workflowRun.findFirst({
    where: { refundCaseId: caseId, status: "PENDING_HUMAN_APPROVAL" },
    orderBy: { startedAt: "desc" },
  });
  const approval = await db.approval.findUniqueOrThrow({ where: { id: approvalId } });
  if (run && (await isThreadPaused(run.threadId).catch(() => false))) {
    const decision: HumanDecision = {
      action: "APPROVE",
      approverId: approval.approverId,
      approvalId,
      approvedAmount: approval.approvedAmount,
      note: approval.approvalNote,
      message: null,
    };
    const final = await resumeRefundWorkflow(run.threadId, decision);
    return final.execution ?? { ok: false, error: "Workflow ended without execution result" };
  }
  void user;
  const result = await executeApprovedRefund({ caseId, approvalId, correlationId });
  if (result.ok && run)
    await db.workflowRun.update({
      where: { id: run.id },
      data: { status: "COMPLETED", finishedAt: new Date() },
    });
  return result;
}

export async function retryProcessing(args: { caseId: string; user: SessionUser; correlationId: string }) {
  const { caseId, user, correlationId } = args;
  if (!can(user.role, "refund:retry")) throw forbidden();
  const kase = await db.refundCase.findUnique({ where: { id: caseId } });
  if (!kase) throw notFound("Case");
  if (!["PROCESSING_FAILED", "APPROVED"].includes(kase.status))
    throw invalidState("Only failed or approved-unprocessed cases can be retried");
  const approval = await db.approval.findFirst({
    where: {
      refundCaseId: caseId,
      action: { in: ["APPROVE", "PARTIAL_APPROVE", "MODIFY_AMOUNT"] },
      confirmedAt: { not: null },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!approval) throw invalidState("No confirmed approval exists for this case");
  await audit({
    correlationId,
    actor: userActor(user),
    action: "REFUND_RETRY_REQUESTED",
    entityType: "RefundCase",
    entityId: caseId,
  });
  return processApproval(caseId, approval.id, correlationId, user);
}

// ------------------------------------------------------------------------------------------------
async function resumeOrFinish(caseId: string, decision: HumanDecision, correlationId: string) {
  const run = await db.workflowRun.findFirst({
    where: { refundCaseId: caseId, status: "PENDING_HUMAN_APPROVAL" },
    orderBy: { startedAt: "desc" },
  });
  if (run && (await isThreadPaused(run.threadId).catch(() => false))) {
    await resumeRefundWorkflow(run.threadId, decision);
    return;
  }
  await notifyCustomerOfDecision({
    caseId,
    kind: decision.action === "REJECT" ? "REJECTED" : "MORE_INFO",
    body: decision.message,
    correlationId,
  });
}

export async function rejectCase(args: {
  caseId: string;
  user: SessionUser;
  correlationId: string;
  reason: string;
  customerMessage?: string;
}) {
  const { caseId, user, correlationId } = args;
  if (!can(user.role, "refund:reject"))
    throw forbidden("Only managers and administrators can reject requests");
  const kase = await db.refundCase.findUnique({ where: { id: caseId }, include: { order: true } });
  if (!kase) throw notFound("Case");
  const assessment = await db.agentAssessment.findFirst({
    where: { refundCaseId: caseId },
    orderBy: { createdAt: "desc" },
  });
  const approval = await db.$transaction(async (tx) => {
    const claim = await tx.refundCase.updateMany({
      where: {
        id: caseId,
        status: { in: ["PENDING_HUMAN_APPROVAL", "UNDER_REVIEW", "MORE_INFO_NEEDED", "RECEIVED"] },
      },
      data: { status: "REJECTED", resolvedAt: new Date() },
    });
    if (claim.count === 0) throw invalidState(`Case in status ${kase.status} cannot be rejected`);
    const a = await tx.approval.create({
      data: {
        refundCaseId: caseId,
        assessmentId: assessment?.id,
        approverId: user.id,
        action: "REJECT",
        approvalNote: args.reason,
        confirmedAt: new Date(),
      },
    });
    await audit(
      {
        correlationId,
        actor: userActor(user),
        action: "REFUND_REJECTED",
        entityType: "RefundCase",
        entityId: caseId,
        previous: { status: kase.status },
        next: { status: "REJECTED", reason: args.reason },
      },
      tx,
    );
    return a;
  });
  await shopify()
    .updateOrder(kase.order.shopifyOrderId, { addTag: "refund-rejected" })
    .catch(() => undefined);
  await resumeOrFinish(
    caseId,
    {
      action: "REJECT",
      approverId: user.id,
      approvalId: approval.id,
      approvedAmount: null,
      note: args.reason,
      message: args.customerMessage ?? null,
    },
    correlationId,
  );
  return approval;
}

export async function requestInfo(args: {
  caseId: string;
  user: SessionUser;
  correlationId: string;
  message: string;
}) {
  const { caseId, user, correlationId } = args;
  if (!can(user.role, "case:request_info")) throw forbidden();
  const kase = await db.refundCase.findUnique({ where: { id: caseId } });
  if (!kase) throw notFound("Case");
  const approval = await db.$transaction(async (tx) => {
    const claim = await tx.refundCase.updateMany({
      where: {
        id: caseId,
        status: { in: ["PENDING_HUMAN_APPROVAL", "UNDER_REVIEW", "RECEIVED", "MORE_INFO_NEEDED"] },
      },
      data: { status: "MORE_INFO_NEEDED" },
    });
    if (claim.count === 0) throw invalidState(`Case in status ${kase.status} cannot request information`);
    const a = await tx.approval.create({
      data: {
        refundCaseId: caseId,
        approverId: user.id,
        action: "REQUEST_INFO",
        approvalNote: args.message,
        confirmedAt: new Date(),
      },
    });
    await audit(
      {
        correlationId,
        actor: userActor(user),
        action: "INFO_REQUESTED",
        entityType: "RefundCase",
        entityId: caseId,
        previous: { status: kase.status },
        next: { status: "MORE_INFO_NEEDED", message: args.message },
      },
      tx,
    );
    return a;
  });
  await resumeOrFinish(
    caseId,
    {
      action: "REQUEST_INFO",
      approverId: user.id,
      approvalId: approval.id,
      approvedAmount: null,
      note: null,
      message: args.message,
    },
    correlationId,
  );
}

export async function escalateCase(args: {
  caseId: string;
  user: SessionUser;
  correlationId: string;
  reason: string;
}) {
  if (!can(args.user.role, "case:submit_for_approval")) throw forbidden();
  const kase = await db.refundCase.findUnique({ where: { id: args.caseId } });
  if (!kase) throw notFound("Case");
  if (TERMINAL.includes(kase.status as (typeof TERMINAL)[number])) throw invalidState("Case is closed");
  await db.refundCase.update({
    where: { id: args.caseId },
    data: { requiredApproverRole: "ADMIN", priority: "URGENT" },
  });
  await db.approval.create({
    data: {
      refundCaseId: args.caseId,
      approverId: args.user.id,
      action: "ESCALATE",
      approvalNote: args.reason,
      confirmedAt: new Date(),
    },
  });
  await audit({
    correlationId: args.correlationId,
    actor: userActor(args.user),
    action: "CASE_ESCALATED",
    entityType: "RefundCase",
    entityId: args.caseId,
    previous: { requiredApproverRole: kase.requiredApproverRole, priority: kase.priority },
    next: { requiredApproverRole: "ADMIN", priority: "URGENT", reason: args.reason },
  });
}

export async function assignCase(args: {
  caseIds: string[];
  assigneeId: string | null;
  user: SessionUser;
  correlationId: string;
}) {
  if (!can(args.user.role, "case:assign")) throw forbidden();
  if (args.assigneeId) {
    const u = await db.user.findUnique({ where: { id: args.assigneeId } });
    if (!u || !u.isActive) throw new AppError("VALIDATION_ERROR", "Assignee not found");
  }
  const existing = await db.refundCase.findMany({
    where: { id: { in: args.caseIds } },
    select: { id: true, assignedUserId: true },
  });
  await db.refundCase.updateMany({
    where: { id: { in: existing.map((e) => e.id) } },
    data: { assignedUserId: args.assigneeId },
  });
  for (const e of existing)
    await audit({
      correlationId: args.correlationId,
      actor: userActor(args.user),
      action: "CASE_ASSIGNED",
      entityType: "RefundCase",
      entityId: e.id,
      previous: { assignedUserId: e.assignedUserId },
      next: { assignedUserId: args.assigneeId },
    });
  return existing.length;
}

export async function addNote(args: {
  caseId: string;
  user: SessionUser;
  body: string;
  correlationId: string;
}) {
  if (!can(args.user.role, "case:note")) throw forbidden();
  const note = await db.internalNote.create({
    data: { refundCaseId: args.caseId, authorId: args.user.id, body: args.body },
  });
  await audit({
    correlationId: args.correlationId,
    actor: userActor(args.user),
    action: "INTERNAL_NOTE_ADDED",
    entityType: "RefundCase",
    entityId: args.caseId,
    metadata: { noteId: note.id },
  });
  return note;
}
