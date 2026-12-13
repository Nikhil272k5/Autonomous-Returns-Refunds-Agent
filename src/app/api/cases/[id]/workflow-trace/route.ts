import { route } from "@/lib/api";
import { getWorkflowTrace } from "@/lib/cases/queries";

export const GET = route<{ id: string }>({ permission: "case:view" }, async (_req, _ctx, { id }) => ({
  runs: await getWorkflowTrace(id),
}));
