import { z } from "zod";

export const AGENT_DECISIONS = [
  "APPROVE",
  "PARTIAL_APPROVE",
  "REJECT",
  "REQUEST_MORE_INFO",
  "MANUAL_REVIEW",
  "RETURN_REQUIRED",
] as const;

export const REFUND_TYPES = [
  "FULL_REFUND",
  "PARTIAL_REFUND",
  "STORE_CREDIT",
  "RETURN_REQUIRED",
  "NO_REFUND",
] as const;

/** Strict output contract of Node 7. Validated before anything is persisted. */
export const recommendationSchema = z.object({
  decision: z.enum(AGENT_DECISIONS),
  confidenceScore: z.number().int().min(0).max(100),
  eligibilityStatus: z.enum(["ELIGIBLE", "PARTIALLY_ELIGIBLE", "INELIGIBLE", "NEEDS_REVIEW"]),
  recommendedRefundAmount: z.number().int().min(0), // minor units, from deterministic calculation
  currency: z.string().length(3),
  refundMethod: z.enum(["ORIGINAL_PAYMENT", "STORE_CREDIT", "MANUAL_REVIEW"]),
  recommendedRefundType: z.enum(REFUND_TYPES),
  returnRequired: z.boolean(),
  policyRuleIdsApplied: z.array(z.string()),
  reasoningSummary: z.string().min(1).max(1500),
  customerMessageDraft: z.string().min(1).max(2000),
  internalReviewerNotes: z.string().max(2000),
  missingInformation: z.array(z.string()),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  riskFactors: z.array(z.string()),
  requiresHumanApproval: z.literal(true),
  recommendedNextStep: z.string().min(1).max(500),
});

export type Recommendation = z.infer<typeof recommendationSchema>;

/** The subset the LLM is asked to author. Everything financial/safety-critical is injected deterministically. */
export const modelNarrativeSchema = z.object({
  decision: z.enum(AGENT_DECISIONS),
  confidenceScore: z.number().int().min(0).max(100),
  reasoningSummary: z.string().min(1).max(1500),
  customerMessageDraft: z.string().min(1).max(2000),
  internalReviewerNotes: z.string().max(2000),
  recommendedNextStep: z.string().min(1).max(500),
});
export type ModelNarrative = z.infer<typeof modelNarrativeSchema>;

export const humanDecisionSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "REQUEST_INFO"]),
  approverId: z.string(),
  approvalId: z.string(),
  approvedAmount: z.number().int().min(0).nullable(),
  note: z.string().nullable(),
  message: z.string().nullable(),
});
export type HumanDecision = z.infer<typeof humanDecisionSchema>;
