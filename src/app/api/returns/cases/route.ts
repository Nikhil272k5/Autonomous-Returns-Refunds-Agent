import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api";
import { createCase } from "@/lib/cases/service";
import { createCaseSchema } from "@/lib/validation";
import { analyzeCase } from "@/lib/cases/service";

export const POST = route(
  { rateLimit: { key: "create-case", limit: 5, windowMs: 60_000 } },
  async (req, ctx) => {
    const body = await parseBody(req, createCaseSchema);
    const created = await createCase({ ...body, correlationId: ctx.correlationId });
    // Kick off the AI assessment in the background; the case moves to PENDING_HUMAN_APPROVAL, never to a refund.
    void analyzeCase({ caseId: created.id, actor: null, correlationId: ctx.correlationId }).catch(
      () => undefined,
    );
    return NextResponse.json(
      { caseNumber: created.caseNumber, trackingToken: created.publicTrackingToken },
      { status: 201 },
    );
  },
);
