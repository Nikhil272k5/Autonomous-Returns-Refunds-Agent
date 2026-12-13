import { parseBody, route } from "@/lib/api";
import { escalateCase } from "@/lib/cases/service";
import { escalateSchema } from "@/lib/validation";

export const POST = route<{ id: string }>(
  { permission: "case:submit_for_approval" },
  async (req, ctx, { id }) => {
    const { reason } = await parseBody(req, escalateSchema);
    await escalateCase({ caseId: id, user: ctx.user!, correlationId: ctx.correlationId, reason });
    return { ok: true };
  },
);
