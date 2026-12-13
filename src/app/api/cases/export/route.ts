import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { parseQuery, route } from "@/lib/api";
import { listCases } from "@/lib/cases/queries";
import { caseListQuerySchema } from "@/lib/validation";

/** CSV-injection safe: cells starting with = + - @ are prefixed with an apostrophe. */
const cell = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export const GET = route({ permission: "case:view" }, async (req, ctx) => {
  const q = parseQuery(req, caseListQuerySchema);
  const { items } = await listCases({ ...q, page: 1, pageSize: 100 });
  const header = [
    "Case",
    "Created",
    "Customer",
    "Email",
    "Order",
    "Type",
    "Reason",
    "Requested (minor units)",
    "Currency",
    "AI recommendation",
    "Risk",
    "Status",
    "Assigned",
  ];
  const rows = items.map((c) => [
    c.caseNumber,
    c.createdAt.toISOString(),
    c.customerName,
    c.customerEmail,
    c.orderNumber,
    c.requestType,
    c.reason,
    c.requestedAmount,
    c.currency,
    c.aiDecision,
    c.riskLevel,
    c.status,
    c.assignedUser?.name,
  ]);
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "CASES_EXPORTED",
    entityType: "RefundCase",
    entityId: "bulk",
    metadata: { rows: rows.length },
  });
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="refund-cases-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});
