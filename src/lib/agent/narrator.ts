import { ChatOpenAI } from "@langchain/openai";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/utils";
import { wrapUntrusted } from "@/lib/security/sanitize";
import type { PolicyEvaluation } from "@/lib/policy-engine/evaluate";
import type { RefundCalculation } from "@/lib/refund-engine/calculate";
import type { RiskAssessment } from "@/lib/refund-engine/risk";
import { SYSTEM_PROMPT } from "./prompts";
import { modelNarrativeSchema, type AGENT_DECISIONS, type ModelNarrative } from "./schemas";
import type { CaseSnapshot } from "./types";

export type Decision = (typeof AGENT_DECISIONS)[number];

/** Facts handed to the narrator. All money fields are pre-computed by deterministic code. */
export interface NarrationFacts {
  caseSnap: CaseSnapshot;
  baselineDecision: Decision;
  baselineConfidence: number;
  evaluation: PolicyEvaluation | null;
  calculation: RefundCalculation | null;
  risk: RiskAssessment | null;
  missingInformation: string[];
  policyLabel: string;
  currency: string;
  customerFirstName: string;
}

export interface Narrator {
  readonly source: "openai" | "rules";
  narrate(facts: NarrationFacts): Promise<ModelNarrative>;
}

const NEXT_STEP: Record<Decision, string> = {
  APPROVE: "Review the calculation and approve to issue the refund.",
  PARTIAL_APPROVE: "Review the deductions and approve the partial refund (or adjust the amount).",
  REJECT: "Confirm the policy blocker and reject the request with the drafted message.",
  REQUEST_MORE_INFO: "Send the information request to the customer and pause the case.",
  MANUAL_REVIEW: "Investigate the flagged items before deciding; escalate if needed.",
  RETURN_REQUIRED: "Send return instructions; approve the refund once the return is received.",
};

/** Deterministic narrator used when no LLM key is configured (and as fallback on LLM failure). */
export const rulesNarrator: Narrator = {
  source: "rules",
  async narrate(f) {
    const d = f.baselineDecision;
    const money = (c: number) => formatMoney(c, f.currency);
    const amount = f.calculation ? money(f.calculation.finalRefund) : money(0);
    const rules = f.evaluation?.appliedRuleIds.join(", ") || "n/a";
    const blockers = f.evaluation?.hardBlockers.map((b) => `${b.ruleId}: ${b.message}`) ?? [];
    const reviews = f.evaluation?.manualReviewReasons.map((b) => `${b.ruleId}: ${b.message}`) ?? [];

    const summaryParts: string[] = [];
    if (d === "APPROVE" || d === "PARTIAL_APPROVE")
      summaryParts.push(
        `Request is eligible under ${f.policyLabel}. Calculated refund is ${amount} (rules ${rules}).`,
      );
    if (d === "PARTIAL_APPROVE" && f.calculation) {
      const ded = f.calculation.restockingFee + f.calculation.returnLabelFee;
      if (ded > 0) summaryParts.push(`Deductions of ${money(ded)} apply (restocking/return label).`);
      if (f.evaluation?.items.some((i) => !i.eligible))
        summaryParts.push("Some requested items are not eligible.");
    }
    if (d === "REJECT") summaryParts.push(`Not eligible under ${f.policyLabel}: ${blockers.join(" ")}`);
    if (d === "REQUEST_MORE_INFO")
      summaryParts.push(`Cannot assess yet. Missing: ${f.missingInformation.join("; ")}.`);
    if (d === "MANUAL_REVIEW")
      summaryParts.push(
        `Human investigation required: ${[...reviews, ...(f.risk?.forcesManualReview ? ["risk level " + f.risk.level] : [])].join(" ")}`,
      );
    if (d === "RETURN_REQUIRED")
      summaryParts.push(
        `Eligible for ${amount}, but the item must be returned (R13) before the refund is released.`,
      );

    const customerMessage: Record<Decision, string> = {
      APPROVE: `Hi ${f.customerFirstName}, thanks for contacting us. Your request has been reviewed and we're preparing your refund of ${amount} to your original payment method. You'll receive a confirmation once it's issued.`,
      PARTIAL_APPROVE: `Hi ${f.customerFirstName}, thanks for contacting us. After reviewing your request under our returns policy, we're able to offer a refund of ${amount}. A confirmation will follow once it's issued.`,
      REJECT: `Hi ${f.customerFirstName}, thank you for reaching out. Unfortunately we're unable to approve this request under our returns policy. If you have additional information you'd like us to consider, just reply to this message.`,
      REQUEST_MORE_INFO: `Hi ${f.customerFirstName}, thanks for your request. To continue, could you please provide: ${f.missingInformation.join("; ") || "a few more details"}? Once we have this we'll review it right away.`,
      MANUAL_REVIEW: `Hi ${f.customerFirstName}, thanks for your request. A member of our team is reviewing it and will update you shortly.`,
      RETURN_REQUIRED: `Hi ${f.customerFirstName}, thanks for your request. Please send the item(s) back using the instructions we'll email you. Once we receive them, we'll process your refund of ${amount}.`,
    };

    const notes = [
      `Policy rules evaluated: ${rules}.`,
      f.risk
        ? `Risk: ${f.risk.level} (${f.risk.factors.map((r) => r.label).join("; ") || "no factors"}).`
        : "",
      ...reviews,
    ]
      .filter(Boolean)
      .join(" ");

    return {
      decision: d,
      confidenceScore: f.baselineConfidence,
      reasoningSummary: summaryParts.join(" ").slice(0, 1500),
      customerMessageDraft: customerMessage[d],
      internalReviewerNotes: notes.slice(0, 2000),
      recommendedNextStep: NEXT_STEP[d],
    };
  },
};

function openAiNarrator(): Narrator {
  return {
    source: "openai",
    async narrate(f) {
      const e = env();
      const llm = new ChatOpenAI({
        model: e.OPENAI_MODEL,
        apiKey: e.OPENAI_API_KEY,
        temperature: 0,
        timeout: 25_000,
        maxRetries: 1,
        ...(e.OPENAI_BASE_URL ? { configuration: { baseURL: e.OPENAI_BASE_URL } } : {}),
      }).withStructuredOutput(modelNarrativeSchema, { name: "refund_recommendation" });

      // Verified facts only. Free text from the customer is clearly delimited as untrusted data.
      const facts = {
        caseNumber: f.caseSnap.caseNumber,
        requestType: f.caseSnap.requestType,
        reason: f.caseSnap.reason,
        policy: f.policyLabel,
        deterministicDecisionProposal: f.baselineDecision,
        calculationMinorUnits: f.calculation,
        currency: f.currency,
        policyEvaluation: f.evaluation && {
          eligible: f.evaluation.eligible,
          appliedRuleIds: f.evaluation.appliedRuleIds,
          hardBlockers: f.evaluation.hardBlockers,
          manualReviewReasons: f.evaluation.manualReviewReasons,
          returnRequired: f.evaluation.returnRequired,
        },
        risk: f.risk && { level: f.risk.level, factors: f.risk.factors.map((x) => x.label) },
        missingInformation: f.missingInformation,
        evidenceFilesProvided: f.caseSnap.evidenceCount,
      };
      const result = await llm.invoke([
        new SystemMessage(SYSTEM_PROMPT),
        new HumanMessage(
          `Verified case facts (JSON):\n${JSON.stringify(facts)}\n\n${wrapUntrusted("customer_description", f.caseSnap.description)}\n\n` +
            `Customer first name: ${f.customerFirstName}. Produce the structured recommendation.`,
        ),
      ]);
      return modelNarrativeSchema.parse(result);
    },
  };
}

export function getNarrator(): Narrator {
  return env().OPENAI_API_KEY ? openAiNarrator() : rulesNarrator;
}
