import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { can, type Permission, type Role } from "./permissions";

export const SESSION_COOKIE = "refundops_session";
const SESSION_TTL_SECONDS = 60 * 60 * 8;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

function key() {
  return new TextEncoder().encode(env().AUTH_SECRET);
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({ name: user.name, email: user.email, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(key());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return {
      id: payload.sub,
      name: String(payload.name),
      email: String(payload.email),
      role: payload.role as Role,
    };
  } catch {
    return null;
  }
}

/**
 * LOCAL DEMO ONLY: credential login against seeded users.
 * Production: replace with Auth.js (OIDC/SAML) and keep `getSessionUser()` as the single seam.
 */
export async function authenticateDemo(email: string, password: string): Promise<SessionUser | null> {
  if (!env().DEMO_AUTH_ENABLED) throw new AppError("FORBIDDEN", "Demo authentication is disabled");
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  // Compare against a dummy hash when the user is missing to keep timing uniform.
  const hash = user?.passwordHash ?? "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi";
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok || !user.isActive) return null;
  await db.user.update({ where: { id: user.id }, data: { lastActiveAt: new Date() } });
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

export async function setSessionCookie(user: SessionUser) {
  const token = await createSessionToken(user);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env().APP_URL.startsWith("https://"), // https deployments only; plain-http localhost demo still works
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (!session) return null;
  // Re-check the DB on every request so deactivation / role changes apply immediately.
  const user = await db.user.findUnique({ where: { id: session.id } });
  if (!user || !user.isActive) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

export async function requireUser(permission?: Permission): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("UNAUTHENTICATED", "Authentication required");
  if (permission && !can(user.role, permission)) throw new AppError("FORBIDDEN", "Insufficient permissions");
  return user;
}
