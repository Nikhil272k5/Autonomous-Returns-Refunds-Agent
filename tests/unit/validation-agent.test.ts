import { describe, expect, it } from "vitest";
import {
  approveSchema,
  createCaseSchema,
  inviteSchema,
  lookupOrderSchema,
  partialApproveSchema,
  policyCreateSchema,
  rejectSchema,
  caseListQuerySchema,
} from "@/lib/validation";
import { DEFAULT_POLICY_RULES } from "@/lib/policy-engine/rules";
import { modelNarrativeSchema, recommendationSchema } from "@/lib/agent/schemas";
import {
  baselineDecision,
  buildRecommendation,
  reconcileDecision,
  refundTypeFor,
} from "@/lib/agent/recommend";
import { evaluatePolicy } from "@/lib/policy-engine/evaluate";
import { calculateRefund } from "@/lib/refund-engine/calculate";
import { assessRisk } from "@/lib/refund-engine/risk";
import { calcInput, policyInput, riskInput } from "./fixtures";

const validCase = {
  orderNumber: "#1001",
  email: "A@B.com",
  requestType: "REFUND_ONLY",
  reason: "CHANGED_MIND",
  consent: true,
  items: [{ shopifyLineItemId: "x", quantity: 1, condition: "UNOPENED" }],
};

describe("API request validation (zod)", () => {
  it("normalizes e-mail and applies defaults", () => {
    const r = createCaseSchema.parse(validCase);
    expect(r.email).toBe("a@b.com");
    expect(r.preferredResolution).toBe("ORIGINAL_PAYMENT");
    expect(r.evidenceIds).toEqual([]);
  });
  it("requires privacy consent", () =>
    expect(createCaseSchema.safeParse({ ...validCase, consent: false }).success).toBe(false));
  it("rejects bad enums, empty items and oversized descriptions", () => {
    expect(createCaseSchema.safeParse({ ...validCase, reason: "BECAUSE" }).success).toBe(false);
    expect(createCaseSchema.safeParse({ ...validCase, items: [] }).success).toBe(false);
    expect(createCaseSchema.safeParse({ ...validCase, description: "x".repeat(2001) }).success).toBe(false);
  });
  it("rejects injection-looking order numbers", () => {
    expect(lookupOrderSchema.safeParse({ orderNumber: "1001'; DROP TABLE", email: "a@b.com" }).success).toBe(
      false,
    );
    expect(lookupOrderSchema.safeParse({ orderNumber: "1001", email: "not-an-email" }).success).toBe(false);
  });
  it("approval amounts must be non-negative integers in cents", () => {
    expect(approveSchema.safeParse({ confirmed: true, amount: 1050 }).success).toBe(true);
    expect(approveSchema.safeParse({ confirmed: true, amount: 10.5 }).success).toBe(false);
    expect(approveSchema.safeParse({ confirmed: true, amount: -1 }).success).toBe(false);
    expect(approveSchema.safeParse({ amount: 100 }).success).toBe(false); // `confirmed` is mandatory
    expect(partialApproveSchema.safeParse({ confirmed: true }).success).toBe(false);
  });
  it("rejection requires a meaningful reason", () =>
    expect(rejectSchema.safeParse({ reason: "no" }).success).toBe(false));
  it("validates policy payloads end-to-end", () => {
    expect(
      policyCreateSchema.safeParse({ name: "Policy", structuredRules: DEFAULT_POLICY_RULES }).success,
    ).toBe(true);
    expect(
      policyCreateSchema.safeParse({
        name: "Policy",
        structuredRules: { ...DEFAULT_POLICY_RULES, returnWindowDays: -1 },
      }).success,
    ).toBe(false);
  });
  it("invite rejects unknown roles", () =>
    expect(inviteSchema.safeParse({ name: "Al", email: "a@b.com", role: "ROOT" }).success).toBe(false));
  it("list query is coerced and bounded", () => {
    expect(caseListQuerySchema.parse({ page: "2", pageSize: "10", minAmount: "500" })).toMatchObject({
      page: 2,
      pageSize: 10,
      minAmount: 500,
    });
    expect(caseListQuerySchema.safeParse({ pageSize: "5000" }).success).toBe(false);
    expect(caseListQuerySchema.safeParse({ sort: "password" }).success).toBe(false);
  });
});

function pipeline(po: Parameters<typeof policyInput>[0] = {}, ro: Parameters<typeof riskInput>[0] = {}) {
  const evaluation = evaluatePolicy(policyInput(po), DEFAULT_POLICY_RULES);
  const calculation = calculateRefund(calcInput());
  const risk = assessRisk(riskInput(ro));
  return { evaluation, calculation, risk };
}
const narrative = {
  decision: "APPROVE" as const,
  confidenceScore: 90,
  reasoningSummary: "ok",
  customerMessageDraft: "Hi",
  internalReviewerNotes: "",
  recommendedNextStep: "Approve",
};

describe("agent structured output", () => {
  it("builds a schema-valid recommendation that always requires human approval", () => {
    const p = pipeline();
    const base = baselineDecision({ missingBlocking: [], missingInformation: [], ...p });
    const rec = buildRecommendation({
      decision: base.decision,
      confidence: base.confidence,
      narrative,
      note: "",
      ...p,
      missingInformation: [],
      currency: "USD",
    });
    expect(recommendationSchema.safeParse(rec).success).toBe(true);
    expect(rec.requiresHumanApproval).toBe(true);
    expect(rec.recommendedRefundAmount).toBe(p.calculation.finalRefund); // money comes from the calculator
  });

  it("rejects outputs that waive human approval or contain invalid values", () => {
    const p = pipeline();
    const rec = buildRecommendation({
      decision: "APPROVE",
      confidence: 90,
      narrative,
      note: "",
      ...p,
      missingInformation: [],
      currency: "USD",
    });
    expect(recommendationSchema.safeParse({ ...rec, requiresHumanApproval: false }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...rec, confidenceScore: 101 }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...rec, recommendedRefundAmount: 10.5 }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...rec, decision: "REFUND_NOW" }).success).toBe(false);
  });

  it("model narrative schema has no money fields (LLM cannot set amounts)", () => {
    expect(Object.keys(modelNarrativeSchema.shape)).not.toContain("recommendedRefundAmount");
    expect(
      modelNarrativeSchema.safeParse({ ...narrative, recommendedRefundAmount: 999_999 }).data,
    ).not.toHaveProperty("recommendedRefundAmount");
  });

  it("deterministic baseline: ineligible → REJECT, high risk → MANUAL_REVIEW, missing info → REQUEST_MORE_INFO", () => {
    expect(
      baselineDecision({ missingBlocking: [], missingInformation: [], ...pipeline({ delivered: 60 }) })
        .decision,
    ).toBe("REJECT");
    expect(
      baselineDecision({
        missingBlocking: [],
        missingInformation: [],
        ...pipeline({}, { chargebackCount: 1, refundRequestsLast90Days: 5 }),
      }).decision,
    ).toBe("MANUAL_REVIEW");
    expect(
      baselineDecision({ missingBlocking: ["order"], missingInformation: [], ...pipeline() }).decision,
    ).toBe("REQUEST_MORE_INFO");
    expect(
      baselineDecision({ missingBlocking: [], missingInformation: ["photos"], ...pipeline() }).decision,
    ).toBe("REQUEST_MORE_INFO");
    expect(
      baselineDecision({
        missingBlocking: [],
        missingInformation: [],
        ...pipeline({ returnReceived: false }),
      }).decision,
    ).toBe("RETURN_REQUIRED");
  });

  it("the model may escalate but can never turn a REJECT / MANUAL_REVIEW into an approval", () => {
    expect(reconcileDecision("APPROVE", 90, { ...narrative, decision: "MANUAL_REVIEW" }).decision).toBe(
      "MANUAL_REVIEW",
    );
    expect(reconcileDecision("REJECT", 90, { ...narrative, decision: "APPROVE" }).decision).toBe("REJECT");
    expect(reconcileDecision("MANUAL_REVIEW", 55, { ...narrative, decision: "APPROVE" }).decision).toBe(
      "MANUAL_REVIEW",
    );
    expect(reconcileDecision("APPROVE", 90, { ...narrative, decision: "REJECT" }).decision).toBe("APPROVE");
  });

  it("model confidence is clamped near the deterministic baseline", () => {
    expect(reconcileDecision("APPROVE", 70, { ...narrative, confidenceScore: 100 }).confidence).toBe(75);
    expect(reconcileDecision("APPROVE", 70, { ...narrative, confidenceScore: 0 }).confidence).toBe(55);
  });

  it("maps decisions to refund types", () => {
    expect(refundTypeFor("REJECT", "ORIGINAL_PAYMENT", 0)).toBe("NO_REFUND");
    expect(refundTypeFor("RETURN_REQUIRED", "ORIGINAL_PAYMENT", 100)).toBe("RETURN_REQUIRED");
    expect(refundTypeFor("PARTIAL_APPROVE", "ORIGINAL_PAYMENT", 100)).toBe("PARTIAL_REFUND");
    expect(refundTypeFor("APPROVE", "STORE_CREDIT", 100)).toBe("STORE_CREDIT");
    expect(refundTypeFor("APPROVE", "ORIGINAL_PAYMENT", 100)).toBe("FULL_REFUND");
  });

  it("a rejected request recommends $0", () => {
    const p = pipeline({ delivered: 60 });
    const rec = buildRecommendation({
      decision: "REJECT",
      confidence: 90,
      narrative,
      note: "",
      ...p,
      missingInformation: [],
      currency: "USD",
    });
    expect(rec.recommendedRefundAmount).toBe(0);
  });
});
