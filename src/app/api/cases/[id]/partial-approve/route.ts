import { parseBody, route } from "@/lib/api";
import { approveCase } from "@/lib/cases/service";
import { partialApproveSchema } from "@/lib/validation";

export const POST = route<{ id: string }>({ permission: "refund:approve" }, async (req, ctx, { id }) => {
  const body = await parseBody(req, partialApproveSchema);
  const result = await approveCase({
    caseId: id,
    user: ctx.user!,
    correlationId: ctx.correlationId,
    partial: true,
    ...body,
  });
  return {
    approvalId: result.approvalId,
    execution: {
      ok: result.execution.ok,
      stripeRefundId: result.execution.stripeRefundId,
      amount: result.execution.amount,
      error: result.execution.ok ? undefined : "Refund processing failed. A manager can retry safely.",
    },
  };
});
