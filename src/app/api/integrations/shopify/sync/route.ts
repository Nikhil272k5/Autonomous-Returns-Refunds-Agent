import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { route } from "@/lib/api";
import { shopify } from "@/lib/integrations/shopify";

export const POST = route({ permission: "integrations:manage" }, async (_req, ctx) => {
  const res = await shopify().syncOrders();
  await db.integrationConnection.updateMany({
    where: { provider: "shopify" },
    data: { lastSyncedAt: new Date() },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "SHOPIFY_SYNC",
    entityType: "Integration",
    entityId: "shopify",
    metadata: { synced: res.synced },
  });
  return res;
});
