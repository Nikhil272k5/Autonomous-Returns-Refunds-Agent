import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { signEvidenceUrl } from "@/lib/security/signed-url";
import type { z } from "zod";
import type { caseListQuerySchema } from "@/lib/validation";

type ListQuery = z.infer<typeof caseListQuerySchema>;

const latestAssessment = { assessments: { orderBy: { createdAt: "desc" as const }, take: 1 } };

export function buildCaseWhere(q: ListQuery): Prisma.RefundCaseWhereInput {
  const and: Prisma.RefundCaseWhereInput[] = [];
  if (q.q) {
    const t = q.q.replace(/^#/, "");
    and.push({
      OR: [
        { caseNumber: { contains: t, mode: "insensitive" } },
        { id: t },
        { order: { orderNumber: { contains: t } } },
        { customer: { email: { contains: t, mode: "insensitive" } } },
        { customer: { firstName: { contains: t, mode: "insensitive" } } },
        { customer: { lastName: { contains: t, mode: "insensitive" } } },
      ],
    });
  }
  if (q.status) and.push({ status: q.status });
  if (q.reason) and.push({ reason: q.reason });
  if (q.from) and.push({ createdAt: { gte: new Date(q.from) } });
  if (q.to) and.push({ createdAt: { lte: new Date(new Date(q.to).getTime() + 86_399_000) } });
  if (q.minAmount !== undefined) and.push({ requestedAmount: { gte: q.minAmount } });
  if (q.maxAmount !== undefined) and.push({ requestedAmount: { lte: q.maxAmount } });
  if (q.assignee) and.push(q.assignee === "none" ? { assignedUserId: null } : { assignedUserId: q.assignee });
  if (q.shopifyStatus) and.push({ order: { financialStatus: q.shopifyStatus } });
  if (q.approval === "PENDING") and.push({ status: "PENDING_HUMAN_APPROVAL" });
  if (q.approval === "APPROVED")
    and.push({ status: { in: ["APPROVED", "REFUND_PROCESSING", "REFUNDED", "PROCESSING_FAILED"] } });
  if (q.approval === "REJECTED") and.push({ status: "REJECTED" });
  if (q.approval === "NONE") and.push({ status: { in: ["RECEIVED", "UNDER_REVIEW", "MORE_INFO_NEEDED"] } });
  return and.length ? { AND: and } : {};
}

/** Risk / AI recommendation filters apply to the LATEST assessment of each case. */
async function assessmentFilterIds(q: ListQuery): Promise<string[] | null> {
  if (!q.risk && !q.recommendation) return null;
  const rows = await db.$queryRaw<{ refundCaseId: string; r: string; d: string }[]>`
    SELECT DISTINCT ON ("refundCaseId") "refundCaseId", "riskLevel"::text AS r, "decision"::text AS d
    FROM "AgentAssessment" ORDER BY "refundCaseId", "createdAt" DESC`;
  return rows
    .filter((x) => (!q.risk || x.r === q.risk) && (!q.recommendation || x.d === q.recommendation))
    .map((x) => x.refundCaseId);
}

export async function listCases(q: ListQuery) {
  const where = buildCaseWhere(q);
  const ids = await assessmentFilterIds(q);
  const finalWhere: Prisma.RefundCaseWhereInput = ids ? { AND: [where, { id: { in: ids } }] } : where;
  const [total, rows] = await Promise.all([
    db.refundCase.count({ where: finalWhere }),
    db.refundCase.findMany({
      where: finalWhere,
      orderBy: { [q.sort]: q.dir },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: {
        customer: true,
        order: { select: { orderNumber: true, financialStatus: true } },
        assignedUser: { select: { id: true, name: true } },
        ...latestAssessment,
      },
    }),
  ]);
  return {
    total,
    page: q.page,
    pageSize: q.pageSize,
    items: rows.map((c) => ({
      id: c.id,
      caseNumber: c.caseNumber,
      createdAt: c.createdAt,
      status: c.status,
      priority: c.priority,
      requestType: c.requestType,
      reason: c.reason,
      requestedAmount: c.requestedAmount,
      currency: c.currency,
      customerName: `${c.customer.firstName} ${c.customer.lastName}`,
      customerEmail: c.customer.email,
      orderNumber: c.order.orderNumber,
      shopifyStatus: c.order.financialStatus,
      assignedUser: c.assignedUser,
      aiDecision: c.assessments[0]?.decision ?? null,
      riskLevel: c.assessments[0]?.riskLevel ?? null,
    })),
  };
}

export async function getCaseDetail(id: string, viewerId?: string, correlationId?: string) {
  const c = await db.refundCase.findUnique({
    where: { id },
    include: {
      customer: true,
      assignedUser: { select: { id: true, name: true, role: true } },
      order: { include: { items: true } },
      items: { include: { orderItem: true } },
      evidence: true,
      assessments: {
        orderBy: { createdAt: "desc" },
        include: { policy: { select: { id: true, name: true, version: true } } },
      },
      approvals: {
        orderBy: { createdAt: "asc" },
        include: { approver: { select: { id: true, name: true, role: true } } },
      },
      stripeRefunds: { orderBy: { createdAt: "asc" } },
      messages: { orderBy: { createdAt: "asc" } },
      notes: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
      workflowRuns: { orderBy: { startedAt: "desc" }, take: 5 },
    },
  });
  if (!c) throw notFound("Case");
  if (viewerId && correlationId && c.assessments[0]) {
    await audit({
      correlationId,
      actor: { type: "USER", id: viewerId },
      action: "RECOMMENDATION_VIEWED",
      entityType: "RefundCase",
      entityId: id,
      metadata: { assessmentId: c.assessments[0].id },
    });
  }
  const events = await db.auditLog.findMany({
    where: { entityType: "RefundCase", entityId: id },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const userIds = [
    ...new Set(events.filter((e) => e.actorType === "USER" && e.actorId).map((e) => e.actorId!)),
  ];
  const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  return {
    ...c,
    evidence: c.evidence.map((e) => ({
      id: e.id,
      fileName: e.fileName,
      mimeType: e.mimeType,
      fileSize: e.fileSize,
      scanStatus: e.scanStatus,
      url: signEvidenceUrl(e.storageKey),
    })),
    events: events.map((e) => ({
      id: e.id,
      createdAt: e.createdAt,
      actorType: e.actorType,
      actorName: e.actorId ? (nameOf.get(e.actorId) ?? null) : null,
      action: e.action,
      status: e.status,
      next: e.newValueJson,
    })),
  };
}

export async function getWorkflowTrace(caseId: string) {
  const runs = await db.workflowRun.findMany({
    where: { refundCaseId: caseId },
    orderBy: { startedAt: "desc" },
    take: 5,
  });
  return runs.map((r) => ({
    id: r.id,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    errorMessage: r.errorMessage,
    trace: r.traceJson,
  }));
}

/** The only data a customer may see. No AI reasoning, risk, fraud signals or internal notes. */
export async function getPublicCase(token: string) {
  const c = await db.refundCase.findUnique({
    where: { publicTrackingToken: token },
    include: {
      order: true,
      items: { include: { orderItem: true } },
      messages: { where: { direction: { in: ["INBOUND", "OUTBOUND"] } }, orderBy: { createdAt: "asc" } },
      stripeRefunds: { where: { status: "SUCCEEDED" } },
    },
  });
  if (!c) throw notFound("Case");
  const labels: Record<string, string> = {
    RECEIVED: "Received",
    UNDER_REVIEW: "Under Review",
    MORE_INFO_NEEDED: "More Information Needed",
    PENDING_HUMAN_APPROVAL: "Pending Human Approval",
    APPROVED: "Approved",
    REFUND_PROCESSING: "Refund Processing",
    PROCESSING_FAILED: "Refund Processing",
    REFUNDED: "Refunded",
    REJECTED: "Rejected",
    CLOSED: "Closed",
  };
  return {
    caseNumber: c.caseNumber,
    status: labels[c.status],
    statusCode: c.status === "PROCESSING_FAILED" ? "REFUND_PROCESSING" : c.status,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    resolvedAt: c.resolvedAt,
    orderNumber: c.order.orderNumber,
    requestType: c.requestType,
    reason: c.reason,
    requestedAmount: c.requestedAmount,
    currency: c.currency,
    refundedAmount: c.stripeRefunds.reduce((s, r) => s + r.amount, 0),
    items: c.items.map((i) => ({ title: i.orderItem.title, quantity: i.requestedQuantity })),
    messages: c.messages.map((m) => ({
      id: m.id,
      direction: m.direction,
      subject: m.subject,
      body: m.body,
      createdAt: m.createdAt,
    })),
  };
}

export async function dashboardMetrics() {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [
    total,
    byStatus,
    pendingReview,
    pendingApproval,
    approvedAgg,
    refundedMonth,
    resolved,
    approvals,
    cases,
    activity,
    attention,
  ] = await Promise.all([
    db.refundCase.count(),
    db.refundCase.groupBy({ by: ["status"], _count: true }),
    db.refundCase.count({ where: { status: { in: ["RECEIVED", "UNDER_REVIEW", "MORE_INFO_NEEDED"] } } }),
    db.refundCase.count({ where: { status: "PENDING_HUMAN_APPROVAL" } }),
    db.approval.aggregate({
      _sum: { approvedAmount: true },
      where: { action: { in: ["APPROVE", "PARTIAL_APPROVE", "MODIFY_AMOUNT"] } },
    }),
    db.stripeRefund.aggregate({
      _sum: { amount: true },
      where: { status: "SUCCEEDED", createdAt: { gte: monthStart } },
    }),
    db.refundCase.findMany({
      where: { resolvedAt: { not: null } },
      select: { createdAt: true, resolvedAt: true },
    }),
    db.approval.findMany({
      where: {
        action: { in: ["APPROVE", "PARTIAL_APPROVE", "MODIFY_AMOUNT", "REJECT"] },
        assessmentId: { not: null },
      },
      include: { assessment: true },
    }),
    db.refundCase.findMany({
      select: {
        createdAt: true,
        reason: true,
        requestedAmount: true,
        items: {
          select: { requestedQuantity: true, orderItem: { select: { title: true, productCategory: true } } },
        },
      },
    }),
    db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
    db.refundCase.findMany({
      where: {
        OR: [
          { status: "PROCESSING_FAILED" },
          {
            priority: { in: ["HIGH", "URGENT"] },
            status: { in: ["PENDING_HUMAN_APPROVAL", "UNDER_REVIEW", "RECEIVED"] },
          },
        ],
      },
      take: 6,
      orderBy: { updatedAt: "desc" },
      include: { customer: true, order: { select: { orderNumber: true } } },
    }),
  ]);
  const avgHours = resolved.length
    ? resolved.reduce((s, c) => s + (c.resolvedAt!.getTime() - c.createdAt.getTime()), 0) /
      resolved.length /
      3_600_000
    : 0;
  const agree = approvals.filter((a) => {
    const rec = a.assessment!.decision;
    const humanApproved = a.action !== "REJECT";
    return humanApproved ? ["APPROVE", "PARTIAL_APPROVE", "RETURN_REQUIRED"].includes(rec) : rec === "REJECT";
  }).length;
  const reasons = new Map<string, number>();
  const products = new Map<string, number>();
  const trend = new Map<string, { count: number; amount: number }>();
  for (const c of cases) {
    reasons.set(c.reason, (reasons.get(c.reason) ?? 0) + 1);
    for (const i of c.items)
      products.set(i.orderItem.title, (products.get(i.orderItem.title) ?? 0) + i.requestedQuantity);
    const day = c.createdAt.toISOString().slice(0, 10);
    const t = trend.get(day) ?? { count: 0, amount: 0 };
    trend.set(day, { count: t.count + 1, amount: t.amount + c.requestedAmount });
  }
  const days: { date: string; count: number; amount: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    days.push({ date: d, ...(trend.get(d) ?? { count: 0, amount: 0 }) });
  }
  return {
    totals: {
      total,
      pendingReview,
      pendingApproval,
      approvedAmount: approvedAgg._sum.approvedAmount ?? 0,
      refundedThisMonth: refundedMonth._sum.amount ?? 0,
      avgResolutionHours: Math.round(avgHours * 10) / 10,
      agreementRate: approvals.length ? Math.round((agree / approvals.length) * 100) : null,
      decisionsCompared: approvals.length,
    },
    byStatus: byStatus.map((s) => ({ status: s.status, count: s._count })),
    reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    topProducts: [...products]
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    trend: days,
    activity: activity.map((a) => ({
      id: a.id,
      createdAt: a.createdAt,
      action: a.action,
      actorType: a.actorType,
      entityId: a.entityId,
      entityType: a.entityType,
      status: a.status,
    })),
    attention: attention.map((c) => ({
      id: c.id,
      caseNumber: c.caseNumber,
      status: c.status,
      priority: c.priority,
      customer: `${c.customer.firstName} ${c.customer.lastName}`,
      orderNumber: c.order.orderNumber,
      requestedAmount: c.requestedAmount,
      currency: c.currency,
      failureReason: c.failureReason,
    })),
  };
}

export async function analyticsData() {
  const [cases, assessments, approvals, users, refunds, orderItems] = await Promise.all([
    db.refundCase.findMany({
      include: {
        order: { select: { paymentMethod: true } },
        items: { include: { orderItem: { select: { productCategory: true, title: true } } } },
        assignedUser: { select: { name: true } },
      },
    }),
    db.agentAssessment.findMany({
      select: {
        confidenceScore: true,
        riskLevel: true,
        refundCaseId: true,
        createdAt: true,
        decision: true,
        policy: { select: { version: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.approval.findMany({ where: { assessmentId: { not: null } }, include: { assessment: true } }),
    db.user.findMany({
      where: { role: { in: ["SUPPORT_AGENT", "MANAGER"] }, isActive: true },
      select: { id: true, name: true },
    }),
    db.stripeRefund.findMany({ where: { status: "SUCCEEDED" } }),
    db.orderItem.groupBy({ by: ["productCategory"], _sum: { quantity: true } }),
  ]);
  const week = (d: Date) => {
    const x = new Date(d);
    x.setUTCDate(x.getUTCDate() - x.getUTCDay());
    return x.toISOString().slice(0, 10);
  };
  const month = (d: Date) => d.toISOString().slice(0, 7);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const bucket = (fn: (d: Date) => string) => {
    const m = new Map<string, { count: number; amount: number }>();
    for (const c of cases) {
      const k = fn(c.createdAt);
      const v = m.get(k) ?? { count: 0, amount: 0 };
      m.set(k, { count: v.count + 1, amount: v.amount + c.requestedAmount });
    }
    return [...m].map(([period, v]) => ({ period, ...v })).sort((a, b) => a.period.localeCompare(b.period));
  };
  const tally = <T>(items: T[], key: (t: T) => string) => {
    const m = new Map<string, number>();
    for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
    return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  };
  const soldByCat = new Map(orderItems.map((o) => [o.productCategory, o._sum.quantity ?? 0]));
  const returnedByCat = new Map<string, number>();
  for (const c of cases)
    for (const i of c.items)
      returnedByCat.set(
        i.orderItem.productCategory,
        (returnedByCat.get(i.orderItem.productCategory) ?? 0) + i.requestedQuantity,
      );
  const latest = new Map<string, (typeof assessments)[number]>();
  for (const a of assessments) latest.set(a.refundCaseId, a);
  const decided = approvals.filter((a) =>
    ["APPROVE", "PARTIAL_APPROVE", "MODIFY_AMOUNT", "REJECT"].includes(a.action),
  );
  const agree = decided.filter((a) =>
    a.action === "REJECT"
      ? a.assessment!.decision === "REJECT"
      : ["APPROVE", "PARTIAL_APPROVE", "RETURN_REQUIRED"].includes(a.assessment!.decision),
  ).length;
  const resolved = cases.filter((c) => c.resolvedAt);
  const avgH = resolved.length
    ? resolved.reduce((s, c) => s + (c.resolvedAt!.getTime() - c.createdAt.getTime()), 0) /
      resolved.length /
      3_600_000
    : 0;
  const conf = new Map<string, number>();
  for (const a of latest.values()) {
    const b = `${Math.floor(a.confidenceScore / 10) * 10}-${Math.floor(a.confidenceScore / 10) * 10 + 9}`;
    conf.set(b, (conf.get(b) ?? 0) + 1);
  }
  const byPolicy = new Map<string, { n: number; manual: number; reject: number }>();
  for (const a of assessments) {
    const k = `v${a.policy.version}`;
    const v = byPolicy.get(k) ?? { n: 0, manual: 0, reject: 0 };
    v.n++;
    if (a.decision === "MANUAL_REVIEW") v.manual++;
    if (a.decision === "REJECT") v.reject++;
    byPolicy.set(k, v);
  }
  return {
    volume: {
      daily: bucket(day).slice(-30),
      weekly: bucket(week).slice(-12),
      monthly: bucket(month).slice(-12),
    },
    totalRefunded: refunds.reduce((s, r) => s + r.amount, 0),
    refundRateByCategory: [...returnedByCat]
      .map(([category, returned]) => ({
        category,
        returned,
        sold: soldByCat.get(category) ?? 0,
        rate: soldByCat.get(category) ? Math.round((returned / (soldByCat.get(category) ?? 1)) * 100) : 0,
      }))
      .sort((a, b) => b.rate - a.rate),
    reasons: tally(cases, (c) => c.reason),
    outcomes: tally(cases, (c) => c.status),
    avgResolutionHours: Math.round(avgH * 10) / 10,
    approvalVsRejection: [
      { name: "Approved", value: decided.filter((a) => a.action !== "REJECT").length },
      { name: "Rejected", value: decided.filter((a) => a.action === "REJECT").length },
    ],
    agreement: {
      rate: decided.length ? Math.round((agree / decided.length) * 100) : null,
      compared: decided.length,
    },
    confidence: [...conf]
      .map(([bucket, count]) => ({ bucket, count }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket)),
    highRiskPct: latest.size
      ? Math.round(
          ([...latest.values()].filter((a) => a.riskLevel === "HIGH" || a.riskLevel === "CRITICAL").length /
            latest.size) *
            100,
        )
      : 0,
    byCurrency: tally(cases, (c) => `${c.currency} / ${c.order.paymentMethod}`),
    workload: users.map((u) => ({
      name: u.name,
      open: cases.filter(
        (c) => c.assignedUser?.name === u.name && !["REFUNDED", "REJECTED", "CLOSED"].includes(c.status),
      ).length,
      closed: cases.filter(
        (c) => c.assignedUser?.name === u.name && ["REFUNDED", "REJECTED", "CLOSED"].includes(c.status),
      ).length,
    })),
    unassigned: cases.filter((c) => !c.assignedUser && !["REFUNDED", "REJECTED", "CLOSED"].includes(c.status))
      .length,
    policyImpact: [...byPolicy].map(([version, v]) => ({
      version,
      assessments: v.n,
      manualReviewPct: Math.round((v.manual / v.n) * 100),
      rejectPct: Math.round((v.reject / v.n) * 100),
    })),
  };
}
