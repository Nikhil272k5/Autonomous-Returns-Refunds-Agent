import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notFound } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { policyCreateSchema } from "@/lib/validation";

export const GET = route({ permission: "policy:view" }, async () => {
  const policies = await db.policy.findMany({
    orderBy: [{ version: "desc" }],
    include: {
      createdBy: { select: { name: true } },
      publishedBy: { select: { name: true } },
      _count: { select: { assessments: true } },
    },
  });
  return { policies };
});

/** Creates a new DRAFT (optionally cloned from an existing version). Published versions are immutable. */
export const POST = route({ permission: "policy:manage" }, async (req, ctx) => {
  const body = await parseBody(req, policyCreateSchema);
  if (body.cloneFromId) {
    const src = await db.policy.findUnique({ where: { id: body.cloneFromId } });
    if (!src) throw notFound("Policy");
  }
  const max = await db.policy.aggregate({ _max: { version: true }, where: { name: body.name } });
  const policy = await db.policy.create({
    data: {
      name: body.name,
      version: (max._max.version ?? 0) + 1,
      status: "DRAFT",
      createdById: ctx.user!.id,
      structuredRulesJson: body.structuredRules as unknown as Prisma.InputJsonValue,
      customerFacingText: body.customerFacingText,
      effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : null,
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "POLICY_CREATED",
    entityType: "Policy",
    entityId: policy.id,
    next: { name: policy.name, version: policy.version },
  });
  return NextResponse.json({ policy }, { status: 201 });
});
