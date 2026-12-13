import { describe, expect, it } from "vitest";
import { assessRisk } from "@/lib/refund-engine/risk";
import { riskInput } from "./fixtures";

describe("assessRisk", () => {
  it("is LOW for a normal customer", () => {
    const r = assessRisk(riskInput());
    expect(r.level).toBe("LOW");
    expect(r.forcesManualReview).toBe(false);
    expect(r.factors).toHaveLength(0);
  });

  it("flags frequent refunds (> limit) as at least MEDIUM with an explanation", () => {
    const r = assessRisk(riskInput({ refundRequestsLast90Days: 4 }));
    expect(r.factors.map((f) => f.code)).toContain("FREQUENT_REFUNDS");
    expect(["MEDIUM", "HIGH", "CRITICAL"]).toContain(r.level);
  });

  it("prior chargebacks plus frequent refunds is HIGH and forces manual review", () => {
    const r = assessRisk(riskInput({ chargebackCount: 1, refundRequestsLast90Days: 4 }));
    expect(r.level === "HIGH" || r.level === "CRITICAL").toBe(true);
    expect(r.forcesManualReview).toBe(true);
  });

  it("mismatched email is HIGH", () => {
    const r = assessRisk(riskInput({ emailMatchesOrder: false }));
    expect(r.factors.map((f) => f.code)).toContain("EMAIL_MISMATCH");
    expect(r.forcesManualReview).toBe(true);
  });

  it("flags excessive requested amounts", () => {
    expect(assessRisk(riskInput({ requestedAmountCents: 99_999 })).factors.map((f) => f.code)).toContain(
      "EXCESSIVE_AMOUNT",
    );
  });

  it("flags repeated damage claims only when the current claim is also damage", () => {
    expect(
      assessRisk(riskInput({ priorDamagedClaims: 2, currentReasonIsDamaged: true })).factors.map(
        (f) => f.code,
      ),
    ).toContain("REPEATED_DAMAGE_CLAIMS");
    expect(
      assessRisk(riskInput({ priorDamagedClaims: 2, currentReasonIsDamaged: false })).factors.map(
        (f) => f.code,
      ),
    ).not.toContain("REPEATED_DAMAGE_CLAIMS");
  });

  it("flags new accounts, high-value orders and prompt injection", () => {
    const codes = assessRisk(
      riskInput({ accountAgeDays: 3, orderTotalCents: 80_000, promptInjectionDetected: true }),
    ).factors.map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining(["NEW_ACCOUNT", "HIGH_VALUE_ORDER", "INSTRUCTION_INJECTION"]),
    );
  });

  it("caps the score at 100 and reaches CRITICAL", () => {
    const r = assessRisk(
      riskInput({
        chargebackCount: 2,
        refundRequestsLast90Days: 8,
        emailMatchesOrder: false,
        requestedAmountCents: 999_999,
        alreadyRefundedAmountCents: 10_800,
        lifetimeOrders: 8,
      }),
    );
    expect(r.score).toBe(100);
    expect(r.level).toBe("CRITICAL");
  });

  it("every factor is explainable (has code, label and positive points)", () => {
    const r = assessRisk(riskInput({ chargebackCount: 1, accountAgeDays: 1, emailMatchesOrder: false }));
    for (const f of r.factors) {
      expect(f.code).toBeTruthy();
      expect(f.label.length).toBeGreaterThan(3);
      expect(f.points).toBeGreaterThan(0);
    }
  });
});
