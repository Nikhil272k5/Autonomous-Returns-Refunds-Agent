import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError, notFound } from "@/lib/errors";
import { route } from "@/lib/api";
import { policyRulesSchema } from "@/lib/policy-engine/rules";

/** Publishing (ADMIN only) atomically archives the previous published version of the same policy. */
export const POST = route<{ id: string }>({ permission: "policy:publish" }, async (_req, ctx, { id }) => {
  const policy = await db.policy.findUnique({ where: { id } });
  if (!policy) throw notFound("Policy");
  if (policy.status !== "DRAFT") throw new AppError("INVALID_STATE", "Only draft policies can be published");
  const valid = policyRulesSchema.safeParse(policy.structuredRulesJson);
  if (!valid.success)
    throw new AppError("VALIDATION_ERROR", "Policy rules are invalid and cannot be published");
  const now = new Date();
  const published = await db.$transaction(async (tx) => {
    const prev = await tx.policy.findMany({ where: { status: "PUBLISHED" } });
    await tx.policy.updateMany({
      where: { status: "PUBLISHED" },
      data: { status: "ARCHIVED", effectiveTo: now },
    });
    const p = await tx.policy.update({
      where: { id },
      data: {
        status: "PUBLISHED",
        publishedById: ctx.user!.id,
        effectiveFrom: policy.effectiveFrom && policy.effectiveFrom < now ? policy.effectiveFrom : now,
      },
    });
    await audit(
      {
        correlationId: ctx.correlationId,
        actor: { type: "USER", id: ctx.user!.id },
        action: "POLICY_PUBLISHED",
        entityType: "Policy",
        entityId: id,
        previous: { archived: prev.map((x) => x.id) },
        next: { version: p.version, status: "PUBLISHED" },
      },
      tx,
    );
    return p;
  });
  return { policy: published };
});
