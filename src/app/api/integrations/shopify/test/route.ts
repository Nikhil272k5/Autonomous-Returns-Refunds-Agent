import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { route } from "@/lib/api";
import { shopify } from "@/lib/integrations/shopify";
import { env } from "@/lib/env";

export const POST = route({ permission: "integrations:manage" }, async (_req, ctx) => {
  let result: { ok: boolean; message: string; shopName?: string };
  try {
    result = await shopify().testConnection();
  } catch (e) {
    result = { ok: false, message: e instanceof Error ? e.message : "Connection failed" };
  }
  const mode = env().SHOPIFY_MODE === "live" ? "live" : "demo";
  await db.integrationConnection.upsert({
    where: { provider: "shopify" },
    update: {
      status: result.ok ? (mode === "demo" ? "DEMO_MODE" : "CONNECTED") : "ERROR",
      environment: mode,
      lastCheckedAt: new Date(),
    },
    create: {
      provider: "shopify",
      environment: mode,
      status: result.ok ? "DEMO_MODE" : "ERROR",
      lastCheckedAt: new Date(),
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "INTEGRATION_TESTED",
    entityType: "Integration",
    entityId: "shopify",
    status: result.ok ? "SUCCESS" : "FAILURE",
    metadata: { message: result.message },
  });
  return result;
});
