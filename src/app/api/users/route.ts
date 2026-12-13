import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { inviteSchema } from "@/lib/validation";

export const GET = route({ permission: "team:view" }, async () => {
  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      lastActiveAt: true,
      createdAt: true,
    },
  });
  return { users };
});

/** Invite: creates an account with a random one-time password (in production: send an invite link via your IdP). */
export const POST = route({ permission: "team:manage" }, async (req, ctx) => {
  const body = await parseBody(req, inviteSchema);
  if (await db.user.findUnique({ where: { email: body.email } }))
    throw new AppError("CONFLICT", "A user with that email already exists");
  const temp = randomBytes(12).toString("base64url");
  const user = await db.user.create({
    data: {
      name: body.name,
      email: body.email,
      role: body.role,
      passwordHash: await bcrypt.hash(temp, 12),
      isActive: true,
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: "USER_INVITED",
    entityType: "User",
    entityId: user.id,
    next: { email: user.email, role: user.role },
  });
  // TODO(external): deliver an invite link via email/IdP instead of returning the temporary credential.
  return NextResponse.json(
    { user: { id: user.id, email: user.email, role: user.role }, temporaryPassword: temp },
    { status: 201 },
  );
});
