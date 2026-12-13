import Stripe from "stripe";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { StripeProviderError, type StripeProvider } from "./types";

let client: Stripe | undefined;

export function stripeClient(): Stripe {
  const key = env().STRIPE_SECRET_KEY;
  if (!key) throw new AppError("INTEGRATION_ERROR", "STRIPE_SECRET_KEY is not configured");
  // Safety: test mode only. A live key is refused so a sandbox demo can never move real money.
  if (!key.startsWith("sk_test_") && !key.startsWith("rk_test_"))
    throw new AppError(
      "INTEGRATION_ERROR",
      "Only Stripe test-mode keys (sk_test_...) are permitted in this build",
    );
  client ??= new Stripe(key, { timeout: 15_000, maxNetworkRetries: 0 });
  return client;
}

export const liveStripe: StripeProvider = {
  mode: "test",
  async getPayment(paymentIntentId) {
    try {
      const pi = await stripeClient().paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
      const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
      const refunded = charge?.amount_refunded ?? 0;
      return {
        paymentIntentId,
        chargeId: charge?.id ?? null,
        amount: pi.amount_received ?? pi.amount,
        amountRefunded: refunded,
        currency: pi.currency,
        status: pi.status,
        refundable: pi.status === "succeeded" && !charge?.refunded && !charge?.disputed,
      };
    } catch (e) {
      throw wrap(e);
    }
  },
  async createRefund({ paymentIntentId, amount, idempotencyKey, metadata }) {
    try {
      const refund = await stripeClient().refunds.create(
        { payment_intent: paymentIntentId, amount, metadata, reason: "requested_by_customer" },
        { idempotencyKey },
      );
      return {
        id: refund.id,
        status: refund.status as "succeeded" | "pending" | "failed" | "canceled" | "requires_action",
        amount: refund.amount,
        currency: refund.currency,
        failureReason: refund.failure_reason ?? null,
        raw: JSON.parse(JSON.stringify(refund)),
      };
    } catch (e) {
      throw wrap(e);
    }
  },
  async testConnection() {
    try {
      const bal = await stripeClient().balance.retrieve();
      return { ok: true, message: "Connected to Stripe (test mode)", livemode: bal.livemode };
    } catch (e) {
      throw wrap(e);
    }
  },
};

function wrap(e: unknown): Error {
  if (e instanceof AppError) return e;
  const err = e as { message?: string; code?: string; raw?: Record<string, unknown> };
  return new StripeProviderError(
    err.message ?? "Stripe error",
    err.code ?? "stripe_error",
    err.raw ? { type: err.raw.type, code: err.raw.code } : undefined,
  );
}
