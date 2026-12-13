import type { PolicyInput } from "@/lib/policy-engine/evaluate";
import type { CalcInput } from "@/lib/refund-engine/calculate";
import type { RiskInput } from "@/lib/refund-engine/risk";

export const NOW = new Date("2026-06-15T12:00:00Z");
export const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

export function policyInput(
  over: Partial<{
    delivered: number | null;
    ordered: number;
    country: string;
    reason: PolicyInput["request"]["reason"];
    type: PolicyInput["request"]["type"];
    condition: PolicyInput["items"][number]["condition"];
    finalSale: boolean;
    digital: boolean;
    digitalActivated: boolean;
    category: string;
    evidence: number;
    returnReceived: boolean;
    chargebacks: number;
    requests90: number;
    total: number;
    refunded: number;
    requested: number;
    refundedQty: number;
    paymentRefundable: boolean;
  }> = {},
): PolicyInput {
  const o = {
    delivered: 5,
    ordered: 10,
    country: "US",
    reason: "CHANGED_MIND" as const,
    type: "RETURN_AND_REFUND" as const,
    condition: "UNOPENED" as const,
    finalSale: false,
    digital: false,
    digitalActivated: false,
    category: "Electronics",
    evidence: 0,
    returnReceived: true,
    chargebacks: 0,
    requests90: 0,
    total: 10_800,
    refunded: 0,
    requested: 10_000,
    refundedQty: 0,
    paymentRefundable: true,
    ...over,
  };
  return {
    now: NOW,
    order: {
      orderDate: daysAgo(o.ordered),
      deliveryDate: o.delivered === null ? null : daysAgo(o.delivered),
      shippingCountry: o.country,
      totalCents: o.total,
      refundedCents: o.refunded,
      trackingNumber: "1Z999",
      paymentRefundable: o.paymentRefundable,
    },
    items: [
      {
        orderItemId: "i1",
        title: "Headphones",
        category: o.category,
        quantity: 1,
        refundedQuantity: o.refundedQty,
        requestedQuantity: 1,
        unitPrice: 10_000,
        isFinalSale: o.finalSale,
        isDigital: o.digital,
        isReturnable: true,
        condition: o.condition,
        digitalActivated: o.digitalActivated,
      },
    ],
    request: {
      type: o.type,
      reason: o.reason,
      evidenceCount: o.evidence,
      requestedAmountCents: o.requested,
      returnReceived: o.returnReceived,
    },
    customer: { chargebackCount: o.chargebacks, refundRequestsLast90Days: o.requests90 },
  };
}

export function calcInput(over: Partial<CalcInput> = {}): CalcInput {
  return {
    items: [
      {
        orderItemId: "i1",
        title: "Headphones",
        unitPrice: 10_000,
        eligibleQuantity: 1,
        restockingFeeApplies: false,
      },
    ],
    order: {
      subtotalCents: 10_000,
      taxCents: 800,
      shippingCents: 0,
      discountCents: 0,
      totalCents: 10_800,
      refundedCents: 0,
    },
    refundShipping: false,
    refundTax: true,
    restockingFeePercent: 10,
    restockingFeeFixedCents: 0,
    returnLabelFeeCents: 699,
    chargeReturnLabel: false,
    requestedAmountCents: null,
    ...over,
  };
}

export function riskInput(over: Partial<RiskInput> = {}): RiskInput {
  return {
    refundRequestsLast90Days: 0,
    maxRefundRequestsPer90Days: 3,
    chargebackCount: 0,
    accountAgeDays: 400,
    requestedAmountCents: 10_000,
    orderTotalCents: 10_800,
    highValueOrderCents: 50_000,
    priorDamagedClaims: 0,
    currentReasonIsDamaged: false,
    emailMatchesOrder: true,
    alreadyRefundedAmountCents: 0,
    promptInjectionDetected: false,
    lifetimeOrders: 5,
    ...over,
  };
}
