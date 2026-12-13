import { createHmac } from "node:crypto";
import { safeEqual } from "./crypto";

/** Shopify: base64(HMAC-SHA256(rawBody, secret)) in X-Shopify-Hmac-Sha256. */
export function verifyShopifyHmac(rawBody: string, header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  const digest = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
  return safeEqual(digest, header);
}
