import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError, notFound } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { policyPatchSchema } from "@/lib/validation";

export const GET = route<{ id: string }>({ permission: "policy:view" }, async (_req, _ctx, { id }) => {
  const policy = await db.policy.findUnique({ where: { id } });
  if (!policy) throw notFound("Policy");
  return { policy };
});

export const PATCH = route<{ id: string }>({ permission: "policy:manage" }, async (req, ctx, { id }) => {
  const body = await parseBody(req, policyPatchSchema);
  const existing = await db.policy.findUnique({ where: { id } });
  if (!existing) throw notFound("Policy");
  // Published/archived versions are immutable so every historical decision stays reproducible.
  if (existing.status !== "DRAFT")
    throw new AppError("INVALID_STATE", "Only draft policies can be edited. Create a new version instead.");
  const updated = await db.policy.update({
    where: { id },
    data: {
      ...(body.name ? { name: body.name } : {}),
      ...(body.structuredRules
        ? { structuredRulesJson: body.structuredRules as unknown as Prisma.InputJsonValue }
        : {}),
      ...(body.customerFacingText !== undefined ? { customerFacingText: body.customerFacingText } : {}),
      ...(body.effectiveFrom !== undefined
        ? { effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : null }
        : {}),
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "POLICY_EDITED",
    entityType: "Policy",
    entityId: id,
    previous: { rules: existing.structuredRulesJson, text: existing.customerFacingText },
    next: { rules: updated.structuredRulesJson, text: updated.customerFacingText },
  });
  return { policy: updated };
});
