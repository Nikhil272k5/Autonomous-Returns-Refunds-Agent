import { env } from "@/lib/env";
import { liveShopify } from "./live";
import { mockShopify } from "./mock";
import type { ShopifyProvider } from "./types";

export function shopify(): ShopifyProvider {
  return env().SHOPIFY_MODE === "live" ? liveShopify : mockShopify;
}
export type { CommerceOrder, CommerceItem, RefundTag, ShopifyProvider } from "./types";
