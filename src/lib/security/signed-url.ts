import { createHmac } from "node:crypto";
import { env } from "@/lib/env";
import { safeEqual } from "./crypto";

/** Short-lived signed URLs for evidence files (HMAC over key + expiry). */
export function signEvidenceUrl(storageKey: string, ttlSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = createHmac("sha256", env().AUTH_SECRET).update(`${storageKey}.${exp}`).digest("hex");
  return `/api/evidence/${storageKey}?exp=${exp}&sig=${sig}`;
}

export function verifyEvidenceSignature(storageKey: string, exp: string | null, sig: string | null): boolean {
  if (!exp || !sig) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = createHmac("sha256", env().AUTH_SECRET).update(`${storageKey}.${exp}`).digest("hex");
  return safeEqual(expected, sig);
}
