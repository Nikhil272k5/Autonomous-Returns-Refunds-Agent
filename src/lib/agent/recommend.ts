import type { PolicyEvaluation } from "@/lib/policy-engine/evaluate";
import type { RefundCalculation } from "@/lib/refund-engine/calculate";
import type { RiskAssessment } from "@/lib/refund-engine/risk";
import type { Decision } from "./narrator";
import type { ModelNarrative, Recommendation } from "./schemas";
import { recommendationSchema } from "./schemas";

export interface BaselineInput {
  missingBlocking: string[];
  missingInformation: string[];
  evaluation: PolicyEvaluation | null;
  calculation: RefundCalculation | null;
  risk: RiskAssessment | null;
}

/** Deterministic decision proposal. Safety invariants live here, not in the prompt. */
export function baselineDecision(i: BaselineInput): { decision: Decision; confidence: number } {
  const { evaluation, calculation, risk } = i;
  if (i.missingBlocking.length > 0 || !evaluation || !calculation || !risk)
    return { decision: "REQUEST_MORE_INFO", confidence: 80 };

  let decision: Decision;
  let confidence: number;
  if (risk.forcesManualReview) {
    decision = "MANUAL_REVIEW";
    confidence = 55;
  } else if (!evaluation.eligible) {
    decision = "REJECT";
    confidence = 90;
  } else if (i.missingInformation.length > 0) {
    decision = "REQUEST_MORE_INFO";
    confidence = 80;
  } else if (evaluation.manualReviewRequired) {
    decision = "MANUAL_REVIEW";
    confidence = 60;
  } else if (calculation.finalRefund <= 0) {
    decision = "MANUAL_REVIEW";
    confidence = 50;
  } else if (evaluation.returnRequired) {
    decision = "RETURN_REQUIRED";
    confidence = 88;
  } else if (
    calculation.restockingFee + calculation.returnLabelFee > 0 ||
    evaluation.items.some((x) => !x.eligible) ||
    calculation.cappedBy !== "NONE"
  ) {
    decision = "PARTIAL_APPROVE";
    confidence = 85;
  } else {
    decision = "APPROVE";
    confidence = 92;
  }
  confidence -= Math.min(20, Math.round(risk.score / 5));
  return { decision, confidence: Math.max(0, Math.min(100, confidence)) };
}

const CONSERVATIVE: ReadonlySet<Decision> = new Set(["MANUAL_REVIEW", "REQUEST_MORE_INFO"]);
const OVERRIDABLE: ReadonlySet<Decision> = new Set(["APPROVE", "PARTIAL_APPROVE", "RETURN_REQUIRED"]);

/**
 * The model may only make the outcome MORE conservative (escalate to manual review / ask for info).
 * It can never turn a deterministic reject/manual-review into an approval.
 */
export function reconcileDecision(baseline: Decision, baselineConfidence: number, narrative: ModelNarrative) {
  let decision = baseline;
  let note = "";
  if (narrative.decision !== baseline) {
    if (OVERRIDABLE.has(baseline) && CONSERVATIVE.has(narrative.decision)) {
      decision = narrative.decision;
      note = `Model escalated ${baseline} -> ${narrative.decision}.`;
    } else {
      note = `Model proposed ${narrative.decision} but deterministic safeguards require ${baseline}.`;
    }
  }
  const confidence = Math.max(
    baselineConfidence - 15,
    Math.min(baselineConfidence + 5, narrative.confidenceScore),
  );
  return { decision, confidence: Math.max(0, Math.min(100, confidence)), note };
}

export function refundTypeFor(
  decision: Decision,
  method: "ORIGINAL_PAYMENT" | "STORE_CREDIT" | "MANUAL_REVIEW",
  amount: number,
): Recommendation["recommendedRefundType"] {
  if (decision === "REJECT" || amount === 0) return "NO_REFUND";
  if (decision === "RETURN_REQUIRED") return "RETURN_REQUIRED";
  if (method === "STORE_CREDIT") return "STORE_CREDIT";
  if (decision === "PARTIAL_APPROVE") return "PARTIAL_REFUND";
  return "FULL_REFUND";
}

export function buildRecommendation(args: {
  decision: Decision;
  confidence: number;
  narrative: ModelNarrative;
  note: string;
  evaluation: PolicyEvaluation | null;
  calculation: RefundCalculation | null;
  risk: RiskAssessment | null;
  missingInformation: string[];
  currency: string;
}): Recommendation {
  const { decision, evaluation, calculation, risk } = args;
  const amount = decision === "REJECT" ? 0 : (calculation?.finalRefund ?? 0);
  const method = evaluation?.refundMethod ?? "MANUAL_REVIEW";
  const eligibility = !evaluation
    ? "NEEDS_REVIEW"
    : !evaluation.eligible
      ? "INELIGIBLE"
      : evaluation.items.some((i) => !i.eligible) || (calculation?.cappedBy ?? "NONE") !== "NONE"
        ? "PARTIALLY_ELIGIBLE"
        : evaluation.manualReviewRequired
          ? "NEEDS_REVIEW"
          : "ELIGIBLE";
  return recommendationSchema.parse({
    decision,
    confidenceScore: args.confidence,
    eligibilityStatus: eligibility,
    recommendedRefundAmount: amount,
    currency: args.currency,
    refundMethod: method,
    recommendedRefundType: refundTypeFor(decision, method, amount),
    returnRequired: evaluation?.returnRequired ?? false,
    policyRuleIdsApplied: evaluation?.appliedRuleIds ?? [],
    reasoningSummary: args.narrative.reasoningSummary,
    customerMessageDraft: args.narrative.customerMessageDraft,
    internalReviewerNotes: [args.narrative.internalReviewerNotes, args.note]
      .filter(Boolean)
      .join(" ")
      .slice(0, 2000),
    missingInformation: args.missingInformation,
    riskLevel: risk?.level ?? "MEDIUM",
    riskFactors: risk?.factors.map((f) => f.label) ?? [],
    requiresHumanApproval: true,
    recommendedNextStep: args.narrative.recommendedNextStep,
  });
}
