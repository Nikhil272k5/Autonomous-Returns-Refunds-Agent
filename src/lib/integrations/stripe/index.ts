import { env } from "@/lib/env";
import { liveStripe } from "./live";
import { mockStripe } from "./mock";
import type { StripeProvider } from "./types";

export function stripe(): StripeProvider {
  return env().STRIPE_MODE === "test" ? liveStripe : mockStripe;
}
export * from "./types";
