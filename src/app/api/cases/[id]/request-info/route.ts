import { parseBody, route } from "@/lib/api";
import { requestInfo } from "@/lib/cases/service";
import { requestInfoSchema } from "@/lib/validation";

export const POST = route<{ id: string }>({ permission: "case:request_info" }, async (req, ctx, { id }) => {
  const { message } = await parseBody(req, requestInfoSchema);
  await requestInfo({ caseId: id, user: ctx.user!, correlationId: ctx.correlationId, message });
  return { ok: true };
});
