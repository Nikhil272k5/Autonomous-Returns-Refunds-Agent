import { route } from "@/lib/api";
import { analyzeCase } from "@/lib/cases/service";

export const POST = route<{ id: string }>({ permission: "case:analyze" }, async (_req, ctx, { id }) => {
  const a = await analyzeCase({ caseId: id, actor: ctx.user!, correlationId: ctx.correlationId });
  return { assessmentId: a.id, decision: a.decision };
});
