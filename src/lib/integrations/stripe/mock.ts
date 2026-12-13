import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { StripeProviderError, type StripePayment, type StripeProvider } from "./types";

/**
 * Stripe simulator for demo mode. Payments are derived from the seeded Order rows.
 * Deterministic behaviours (for demos & tests):
 *  - payment intents containing "_fail"  -> card_declined style failure
 *  - the same idempotency key always returns the same refund id (like Stripe)
 */
export const mockStripe: StripeProvider = {
  mode: "mock",
  async getPayment(paymentIntentId): Promise<StripePayment> {
    const order = await db.order.findFirst({ where: { stripePaymentIntentId: paymentIntentId } });
    if (!order) throw new StripeProviderError("No such payment_intent", "resource_missing");
    return {
      paymentIntentId,
      chargeId: order.stripeChargeId,
      amount: order.totalAmount,
      amountRefunded: order.refundedAmount,
      currency: order.currency.toLowerCase(),
      status: "succeeded",
      refundable: order.financialStatus !== "refunded" && order.financialStatus !== "pending",
    };
  },
  async createRefund({ paymentIntentId, amount, idempotencyKey, metadata }) {
    if (paymentIntentId.includes("_fail")) {
      throw new StripeProviderError(
        "Simulated Stripe failure: the charge could not be refunded",
        "charge_already_refunded_or_disputed",
        {
          simulated: true,
        },
      );
    }
    const payment = await this.getPayment(paymentIntentId);
    if (amount > payment.amount - payment.amountRefunded)
      throw new StripeProviderError(
        "Refund amount is greater than unrefunded amount on charge",
        "amount_too_large",
      );
    const id = `re_mock_${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 20)}`;
    return {
      id,
      status: "succeeded",
      amount,
      currency: payment.currency,
      raw: {
        id,
        object: "refund",
        amount,
        currency: payment.currency,
        payment_intent: paymentIntentId,
        status: "succeeded",
        metadata,
        mock: true,
      },
    };
  },
  async testConnection() {
    return { ok: true, message: "Mock Stripe simulator active (no network calls)", livemode: false };
  },
};
