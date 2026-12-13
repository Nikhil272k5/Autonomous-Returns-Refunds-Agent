import type { RiskLevel } from "@/lib/domain/types";

export interface RiskInput {
  refundRequestsLast90Days: number;
  maxRefundRequestsPer90Days: number;
  chargebackCount: number;
  accountAgeDays: number;
  requestedAmountCents: number;
  orderTotalCents: number;
  highValueOrderCents: number;
  /** Prior refund cases by this customer whose reason was damaged product. */
  priorDamagedClaims: number;
  currentReasonIsDamaged: boolean;
  emailMatchesOrder: boolean;
  alreadyRefundedAmountCents: number;
  /** Customer free text contained instruction-injection patterns. */
  promptInjectionDetected: boolean;
  lifetimeOrders: number;
}

export interface RiskFactor {
  code: string;
  label: string;
  points: number;
}

export interface RiskAssessment {
  score: number; // 0..100
  level: RiskLevel;
  factors: RiskFactor[];
  forcesManualReview: boolean;
}

/**
 * Explainable, additive risk scoring. Uses only behavioural/transaction signals —
 * never protected attributes (name, gender, ethnicity, age, location-as-proxy, etc.).
 */
export function assessRisk(i: RiskInput): RiskAssessment {
  const factors: RiskFactor[] = [];
  const add = (code: string, label: string, points: number) => factors.push({ code, label, points });

  if (i.refundRequestsLast90Days > i.maxRefundRequestsPer90Days)
    add("FREQUENT_REFUNDS", `${i.refundRequestsLast90Days} refund requests in the last 90 days`, 35);
  else if (i.refundRequestsLast90Days >= 2)
    add("REPEAT_REFUNDS", `${i.refundRequestsLast90Days} refund requests in the last 90 days`, 12);

  if (i.chargebackCount > 0) add("PRIOR_CHARGEBACK", `${i.chargebackCount} prior chargeback(s)`, 40);
  if (i.accountAgeDays < 14) add("NEW_ACCOUNT", `Account is only ${i.accountAgeDays} days old`, 12);
  if (i.priorDamagedClaims >= 2 && i.currentReasonIsDamaged)
    add("REPEATED_DAMAGE_CLAIMS", `${i.priorDamagedClaims + 1} damaged-item claims on record`, 25);
  if (!i.emailMatchesOrder) add("EMAIL_MISMATCH", "Request email differs from order email", 45);
  if (i.alreadyRefundedAmountCents > 0)
    add(
      "PREVIOUSLY_REFUNDED",
      "Order already has refund activity",
      i.alreadyRefundedAmountCents >= i.orderTotalCents ? 30 : 10,
    );
  if (i.orderTotalCents > 0 && i.requestedAmountCents > i.orderTotalCents)
    add("EXCESSIVE_AMOUNT", "Requested amount exceeds the order total", 40);
  if (i.orderTotalCents >= i.highValueOrderCents) add("HIGH_VALUE_ORDER", "High-value order", 18);
  if (
    i.lifetimeOrders > 0 &&
    i.refundRequestsLast90Days / Math.max(i.lifetimeOrders, 1) > 0.6 &&
    i.refundRequestsLast90Days >= 3
  )
    add("HIGH_REFUND_RATIO", "Majority of recent orders were refunded", 15);
  if (i.promptInjectionDetected)
    add("INSTRUCTION_INJECTION", "Customer text contained instruction-like content", 20);

  const score = Math.min(
    100,
    factors.reduce((s, f) => s + f.points, 0),
  );
  const level: RiskLevel = score >= 70 ? "CRITICAL" : score >= 45 ? "HIGH" : score >= 20 ? "MEDIUM" : "LOW";
  return { score, level, factors, forcesManualReview: level === "HIGH" || level === "CRITICAL" };
}
