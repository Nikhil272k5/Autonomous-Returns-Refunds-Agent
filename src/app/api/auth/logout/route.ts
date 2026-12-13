import { clearSessionCookie } from "@/lib/auth/session";
import { route } from "@/lib/api";

export const POST = route({ rateLimit: { key: "logout", limit: 30, windowMs: 60_000 } }, async () => {
  await clearSessionCookie();
  return { ok: true };
});
