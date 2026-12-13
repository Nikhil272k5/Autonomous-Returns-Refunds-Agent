import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { route } from "@/lib/api";

export const POST = route({ permission: "integrations:manage" }, async (_req, ctx) => {
  const live = !!env().OPENAI_API_KEY;
  const result = {
    ok: true,
    message: live
      ? `OpenAI-compatible provider configured (model ${env().OPENAI_MODEL})`
      : "No OPENAI_API_KEY set: using the deterministic rules narrator (demo mode)",
  };
  await db.integrationConnection.upsert({
    where: { provider: "llm" },
    update: { lastCheckedAt: new Date(), status: live ? "CONNECTED" : "DEMO_MODE" },
    create: {
      provider: "llm",
      environment: live ? "openai" : "rules",
      status: live ? "CONNECTED" : "DEMO_MODE",
      lastCheckedAt: new Date(),
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "INTEGRATION_TESTED",
    entityType: "Integration",
    entityId: "llm",
    metadata: { live },
  });
  return result;
});
