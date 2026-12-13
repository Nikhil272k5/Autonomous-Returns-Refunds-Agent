import { parseQuery, route } from "@/lib/api";
import { listCases } from "@/lib/cases/queries";
import { caseListQuerySchema } from "@/lib/validation";

export const GET = route({ permission: "case:view" }, async (req) =>
  listCases(parseQuery(req, caseListQuerySchema)),
);
