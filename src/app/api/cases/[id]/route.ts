import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/permissions";
import { AppError, forbidden, notFound } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { getCaseDetail } from "@/lib/cases/queries";
import { patchCaseSchema } from "@/lib/validation";
import { env } from "@/lib/env";

export const GET = route<{ id: string }>({ permission: "case:view" }, async (_req, ctx, { id }) => {
  const detail = await getCaseDetail(id, ctx.user!.id, ctx.correlationId);
  return {
    case: detail,
    viewer: { id: ctx.user!.id, role: ctx.user!.role, name: ctx.user!.name },
    approvalNoteRequired: env().APPROVAL_NOTE_REQUIRED,
  };
});

export const PATCH = route<{ id: string }>({ permission: "case:view" }, async (req, ctx, { id }) => {
  const body = await parseBody(req, patchCaseSchema);
  const user = ctx.user!;
  if (!can(user.role, "case:note")) throw forbidden();
  const kase = await db.refundCase.findUnique({ where: { id } });
  if (!kase) throw notFound("Case");
  if (body.status === "CLOSED" && !["REFUNDED", "REJECTED"].includes(kase.status))
    throw new AppError("INVALID_STATE", "Only resolved cases can be closed");
  const updated = await db.refundCase.update({
    where: { id },
    data: {
      ...(body.priority ? { priority: body.priority } : {}),
      ...(body.status ? { status: body.status } : {}),
      ...(body.returnReceived !== undefined
        ? { returnReceivedAt: body.returnReceived ? new Date() : null }
        : {}),
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: user.id },
    action: "CASE_UPDATED",
    entityType: "RefundCase",
    entityId: id,
    previous: { priority: kase.priority, status: kase.status, returnReceivedAt: kase.returnReceivedAt },
    next: body,
  });
  return { case: { id: updated.id, status: updated.status, priority: updated.priority } };
});
