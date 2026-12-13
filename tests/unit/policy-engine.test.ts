import { describe, expect, it } from "vitest";
import { evaluatePolicy } from "@/lib/policy-engine/evaluate";
import { DEFAULT_POLICY_RULES, policyRulesSchema, RULE_CATALOG } from "@/lib/policy-engine/rules";
import { policyInput } from "./fixtures";

const R = DEFAULT_POLICY_RULES;
const ids = (e: ReturnType<typeof evaluatePolicy>) => e.hardBlockers.map((b) => b.ruleId);

describe("policy engine", () => {
  it("R01: accepts a return inside the 30-day window", () => {
    const e = evaluatePolicy(policyInput({ delivered: 10 }), R);
    expect(e.eligible).toBe(true);
    expect(e.appliedRuleIds).toContain("R01");
  });

  it("R01: blocks a change-of-mind return outside the window", () => {
    const e = evaluatePolicy(policyInput({ delivered: 45 }), R);
    expect(e.eligible).toBe(false);
    expect(ids(e)).toContain("R01");
  });

  it("R01: a damaged-item claim outside the window is not blocked but needs manual review", () => {
    const e = evaluatePolicy(
      policyInput({
        delivered: 45,
        reason: "DAMAGED_PRODUCT",
        type: "DAMAGED_ITEM",
        condition: "DAMAGED",
        evidence: 2,
      }),
      R,
    );
    expect(e.eligible).toBe(true);
    expect(e.manualReviewRequired).toBe(true);
  });

  it("R16: country override shortens the window (DE = 14 days)", () => {
    expect(evaluatePolicy(policyInput({ delivered: 20, country: "DE" }), R).eligible).toBe(false);
    expect(evaluatePolicy(policyInput({ delivered: 20, country: "US" }), R).eligible).toBe(true);
  });

  it("R02: unconfirmed delivery requires manual review", () => {
    const e = evaluatePolicy(policyInput({ delivered: null }), R);
    expect(e.manualReviewRequired).toBe(true);
    expect(e.manualReviewReasons.map((m) => m.ruleId)).toContain("R02");
  });

  it("R03: final-sale items are non-returnable", () => {
    const e = evaluatePolicy(policyInput({ finalSale: true }), R);
    expect(e.eligible).toBe(false);
    expect(ids(e)).toContain("R03");
  });

  it("R03: final-sale exception applies for damaged/defective items", () => {
    const e = evaluatePolicy(
      policyInput({
        finalSale: true,
        reason: "DAMAGED_PRODUCT",
        type: "DAMAGED_ITEM",
        condition: "DAMAGED",
        evidence: 1,
      }),
      R,
    );
    expect(e.eligible).toBe(true);
  });

  it("R03: non-returnable categories are blocked", () => {
    expect(evaluatePolicy(policyInput({ category: "Gift Cards" }), R).eligible).toBe(false);
  });

  it("R04: activated digital goods are not refundable", () => {
    const e = evaluatePolicy(policyInput({ digital: true, digitalActivated: true }), R);
    expect(e.eligible).toBe(false);
    expect(ids(e)).toContain("R04");
  });

  it("R05: damage claims without photos are missing evidence", () => {
    const e = evaluatePolicy(
      policyInput({ reason: "DAMAGED_PRODUCT", type: "DAMAGED_ITEM", condition: "DAMAGED", evidence: 0 }),
      R,
    );
    expect(e.evidenceRequired).toBe(true);
    expect(e.missingInformation.join(" ")).toMatch(/photos/i);
  });

  it("R05: late damage claim with evidence is accepted", () => {
    const e = evaluatePolicy(
      policyInput({
        delivered: 12,
        reason: "DAMAGED_PRODUCT",
        type: "DAMAGED_ITEM",
        condition: "DAMAGED",
        evidence: 2,
      }),
      R,
    );
    expect(e.missingInformation).toHaveLength(0);
    expect(e.returnRequired).toBe(false); // photo-evidenced damage does not require shipping the item back
  });

  it("R06: shipping is refunded only for fault claims", () => {
    expect(evaluatePolicy(policyInput(), R).refundShipping).toBe(false);
    expect(evaluatePolicy(policyInput({ reason: "WRONG_ITEM" }), R).refundShipping).toBe(true);
  });

  it("R07: restocking fee applies to opened items, not unopened or faulty ones", () => {
    expect(evaluatePolicy(policyInput({ condition: "OPENED" }), R).items[0].restockingFeeApplies).toBe(true);
    expect(evaluatePolicy(policyInput({ condition: "UNOPENED" }), R).items[0].restockingFeeApplies).toBe(
      false,
    );
    expect(
      evaluatePolicy(policyInput({ condition: "OPENED", reason: "WRONG_ITEM" }), R).items[0]
        .restockingFeeApplies,
    ).toBe(false);
  });

  it("R07: used items are rejected when policy disallows them", () => {
    expect(evaluatePolicy(policyInput({ condition: "USED" }), R).eligible).toBe(false);
  });

  it("R08/R09: approver tier follows the requested amount", () => {
    expect(evaluatePolicy(policyInput({ requested: 20_000 }), R).requiredApproverRole).toBe("MANAGER");
    const big = evaluatePolicy(policyInput({ requested: 120_000, total: 130_000 }), R);
    expect(big.requiredApproverRole).toBe("ADMIN");
    expect(big.appliedRuleIds).toContain("R09");
  });

  it("R10: prior chargebacks force manual review", () => {
    const e = evaluatePolicy(policyInput({ chargebacks: 1 }), R);
    expect(e.manualReviewRequired).toBe(true);
    expect(e.manualReviewReasons.map((m) => m.ruleId)).toContain("R10");
  });

  it("R11: already fully refunded orders are denied", () => {
    const e = evaluatePolicy(policyInput({ refunded: 10_800 }), R);
    expect(e.eligible).toBe(false);
    expect(ids(e)).toContain("R11");
  });

  it("R11: an already-refunded item cannot be refunded again", () => {
    expect(evaluatePolicy(policyInput({ refundedQty: 1 }), R).items[0].eligible).toBe(false);
  });

  it("R11: non-refundable payments are blocked", () => {
    expect(evaluatePolicy(policyInput({ paymentRefundable: false }), R).eligible).toBe(false);
  });

  it("R12: more than 3 requests in 90 days triggers manual review", () => {
    expect(evaluatePolicy(policyInput({ requests90: 3 }), R).manualReviewRequired).toBe(false);
    const e = evaluatePolicy(policyInput({ requests90: 4 }), R);
    expect(e.manualReviewRequired).toBe(true);
    expect(e.manualReviewReasons.map((m) => m.ruleId)).toContain("R12");
  });

  it("R13: physical returns are required before refund unless already received", () => {
    expect(evaluatePolicy(policyInput({ returnReceived: false }), R).returnRequired).toBe(true);
    expect(evaluatePolicy(policyInput({ returnReceived: true }), R).returnRequired).toBe(false);
    expect(
      evaluatePolicy(policyInput({ returnReceived: false, reason: "MISSING_ITEM", type: "MISSING_ITEM" }), R)
        .returnRequired,
    ).toBe(false);
  });

  it("R14: requested quantity above the refundable quantity is flagged", () => {
    const input = policyInput();
    input.items[0].requestedQuantity = 3;
    expect(evaluatePolicy(input, R).items[0].eligible).toBe(false);
  });

  it("R15: high-value orders go to manual review", () => {
    const e = evaluatePolicy(policyInput({ total: 169_900, requested: 169_900 }), R);
    expect(e.manualReviewReasons.map((m) => m.ruleId)).toContain("R15");
  });

  it("policy toggles are honoured (configurable rules)", () => {
    const strict = { ...R, returnWindowDays: 5 };
    expect(evaluatePolicy(policyInput({ delivered: 10 }), strict).eligible).toBe(false);
    const noReturn = { ...R, returnRequiredBeforeRefund: false };
    expect(evaluatePolicy(policyInput({ returnReceived: false }), noReturn).returnRequired).toBe(false);
  });

  it("cites only rules that exist in the catalog", () => {
    const e = evaluatePolicy(policyInput({ delivered: 45, chargebacks: 1, requests90: 5 }), R);
    const known = new Set(RULE_CATALOG.map((r) => r.id));
    for (const id of e.appliedRuleIds) expect(known.has(id)).toBe(true);
  });
});

describe("policyRulesSchema", () => {
  it("accepts the default policy", () => expect(policyRulesSchema.safeParse(R).success).toBe(true));
  it("rejects out-of-range values", () => {
    expect(policyRulesSchema.safeParse({ ...R, returnWindowDays: 999 }).success).toBe(false);
    expect(policyRulesSchema.safeParse({ ...R, restockingFeePercent: 150 }).success).toBe(false);
    expect(policyRulesSchema.safeParse({ ...R, returnLabelFeeCents: 1.5 }).success).toBe(false);
  });
});
