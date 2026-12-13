import { parseBody, route } from "@/lib/api";
import { assignCase } from "@/lib/cases/service";
import { assignSchema } from "@/lib/validation";

export const POST = route<{ id: string }>({ permission: "case:assign" }, async (req, ctx, { id }) => {
  const { assigneeId } = await parseBody(req, assignSchema);
  const n = await assignCase({
    caseIds: [id],
    assigneeId,
    user: ctx.user!,
    correlationId: ctx.correlationId,
  });
  return { updated: n };
});
