import { parseBody, route } from "@/lib/api";
import { rejectCase } from "@/lib/cases/service";
import { rejectSchema } from "@/lib/validation";

export const POST = route<{ id: string }>({ permission: "refund:reject" }, async (req, ctx, { id }) => {
  const body = await parseBody(req, rejectSchema);
  const a = await rejectCase({ caseId: id, user: ctx.user!, correlationId: ctx.correlationId, ...body });
  return { approvalId: a.id };
});
