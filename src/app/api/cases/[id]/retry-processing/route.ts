import { route } from "@/lib/api";
import { retryProcessing } from "@/lib/cases/service";

export const POST = route<{ id: string }>({ permission: "refund:retry" }, async (_req, ctx, { id }) => {
  const r = await retryProcessing({ caseId: id, user: ctx.user!, correlationId: ctx.correlationId });
  return {
    execution: {
      ok: r.ok,
      stripeRefundId: r.stripeRefundId,
      alreadyProcessed: r.alreadyProcessed ?? false,
      error: r.ok ? undefined : "Refund processing failed again. See audit log.",
    },
  };
});
