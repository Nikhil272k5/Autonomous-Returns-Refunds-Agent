import { parseBody, route } from "@/lib/api";
import { approveCase } from "@/lib/cases/service";
import { approveSchema } from "@/lib/validation";

/** Executes a Stripe refund AFTER explicit human confirmation. Permission checked here and again in the service/executor. */
export const POST = route<{ id: string }>({ permission: "refund:approve" }, async (req, ctx, { id }) => {
  const body = await parseBody(req, approveSchema);
  const result = await approveCase({
    caseId: id,
    user: ctx.user!,
    correlationId: ctx.correlationId,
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
