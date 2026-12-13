import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { authenticateDemo, setSessionCookie } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { loginSchema } from "@/lib/validation";

// Brute-force protection on the login endpoint.
export const POST = route({ rateLimit: { key: "login", limit: 10, windowMs: 60_000 } }, async (req, ctx) => {
  const { email, password } = await parseBody(req, loginSchema);
  const user = await authenticateDemo(email, password);
  if (!user) {
    await audit({
      correlationId: ctx.correlationId,
      actor: { type: "SYSTEM", id: "login" },
      action: "LOGIN_FAILED",
      entityType: "User",
      entityId: "unknown",
      status: "FAILURE",
      metadata: { ip: ctx.ip },
    });
    throw new AppError("UNAUTHENTICATED", "Invalid email or password");
  }
  await setSessionCookie(user);
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: user.id },
    action: "LOGIN_SUCCEEDED",
    entityType: "User",
    entityId: user.id,
    metadata: { ip: ctx.ip, userAgent: ctx.userAgent.slice(0, 120) },
  });
  return NextResponse.json({ user });
});
