import { describe, expect, it } from "vitest";
import { assertRefundable, calculateRefund } from "@/lib/refund-engine/calculate";
import { calcInput } from "./fixtures";

describe("calculateRefund", () => {
  it("refunds item subtotal plus proportional tax", () => {
    const r = calculateRefund(calcInput());
    expect(r.itemSubtotal).toBe(10_000);
    expect(r.tax).toBe(800);
    expect(r.finalRefund).toBe(10_800);
    expect(r.cappedBy).toBe("NONE");
  });

  it("excludes tax and shipping when policy says so", () => {
    const r = calculateRefund(
      calcInput({
        refundTax: false,
        refundShipping: false,
        order: {
          subtotalCents: 10_000,
          taxCents: 800,
          shippingCents: 599,
          discountCents: 0,
          totalCents: 11_399,
          refundedCents: 0,
        },
      }),
    );
    expect(r.tax).toBe(0);
    expect(r.shipping).toBe(0);
    expect(r.finalRefund).toBe(10_000);
  });

  it("refunds shipping proportionally when allowed", () => {
    const r = calculateRefund(
      calcInput({
        refundShipping: true,
        order: {
          subtotalCents: 10_000,
          taxCents: 800,
          shippingCents: 599,
          discountCents: 0,
          totalCents: 11_399,
          refundedCents: 0,
        },
      }),
    );
    expect(r.shipping).toBe(599);
    expect(r.finalRefund).toBe(11_399);
  });

  it("applies a percentage restocking fee only to flagged items", () => {
    const r = calculateRefund(
      calcInput({
        items: [
          {
            orderItemId: "i1",
            title: "x",
            unitPrice: 10_000,
            eligibleQuantity: 1,
            restockingFeeApplies: true,
          },
        ],
      }),
    );
    expect(r.restockingFee).toBe(1_000); // 10% of 10,000
    expect(r.finalRefund).toBe(9_800);
  });

  it("adds a fixed restocking fee on top of the percentage", () => {
    const r = calculateRefund(
      calcInput({
        restockingFeeFixedCents: 250,
        items: [
          {
            orderItemId: "i1",
            title: "x",
            unitPrice: 10_000,
            eligibleQuantity: 1,
            restockingFeeApplies: true,
          },
        ],
      }),
    );
    expect(r.restockingFee).toBe(1_250);
  });

  it("charges the return label fee only when requested", () => {
    expect(calculateRefund(calcInput({ chargeReturnLabel: true })).returnLabelFee).toBe(699);
    expect(calculateRefund(calcInput({ chargeReturnLabel: false })).returnLabelFee).toBe(0);
  });

  it("allocates discounts proportionally to the refunded share", () => {
    const r = calculateRefund(
      calcInput({
        items: [
          {
            orderItemId: "i1",
            title: "x",
            unitPrice: 10_000,
            eligibleQuantity: 1,
            restockingFeeApplies: false,
          },
        ],
        order: {
          subtotalCents: 20_000,
          taxCents: 1_440,
          shippingCents: 0,
          discountCents: 2_000,
          totalCents: 19_440,
          refundedCents: 0,
        },
      }),
    );
    expect(r.discounts).toBe(1_000);
    expect(r.tax).toBe(720);
    expect(r.finalRefund).toBe(9_720);
  });

  it("never exceeds the remaining refundable balance", () => {
    const r = calculateRefund(
      calcInput({
        order: {
          subtotalCents: 10_000,
          taxCents: 800,
          shippingCents: 0,
          discountCents: 0,
          totalCents: 10_800,
          refundedCents: 9_000,
        },
      }),
    );
    expect(r.maximumRefundable).toBe(1_800);
    expect(r.finalRefund).toBe(1_800);
    expect(r.cappedBy).toBe("MAX_REFUNDABLE");
  });

  it("caps at the customer-requested amount", () => {
    const r = calculateRefund(calcInput({ requestedAmountCents: 5_000 }));
    expect(r.finalRefund).toBe(5_000);
    expect(r.cappedBy).toBe("REQUESTED_AMOUNT");
  });

  it("never returns a negative refund when fees exceed the value", () => {
    const r = calculateRefund(calcInput({ chargeReturnLabel: true, returnLabelFeeCents: 50_000 }));
    expect(r.finalRefund).toBe(0);
  });

  it("returns zero when no item is eligible", () => {
    const r = calculateRefund(
      calcInput({
        items: [
          {
            orderItemId: "i1",
            title: "x",
            unitPrice: 10_000,
            eligibleQuantity: 0,
            restockingFeeApplies: false,
          },
        ],
      }),
    );
    expect(r.finalRefund).toBe(0);
    expect(r.cappedBy).toBe("ZERO_ELIGIBLE");
  });

  it("only produces integer amounts (no floating-point cents)", () => {
    const r = calculateRefund(
      calcInput({
        items: [
          {
            orderItemId: "i1",
            title: "x",
            unitPrice: 3_333,
            eligibleQuantity: 1,
            restockingFeeApplies: true,
          },
        ],
        order: {
          subtotalCents: 9_999,
          taxCents: 801,
          shippingCents: 599,
          discountCents: 333,
          totalCents: 11_066,
          refundedCents: 0,
        },
        refundShipping: true,
      }),
    );
    for (const v of [r.itemSubtotal, r.discounts, r.tax, r.shipping, r.restockingFee, r.finalRefund])
      expect(Number.isInteger(v)).toBe(true);
  });
});

describe("assertRefundable", () => {
  it("accepts amounts within the balance", () => expect(() => assertRefundable(500, 500)).not.toThrow());
  it("rejects zero, negative and fractional amounts", () => {
    for (const bad of [0, -1, 10.5]) expect(() => assertRefundable(bad, 1_000)).toThrow();
  });
  it("rejects amounts above the balance", () => expect(() => assertRefundable(501, 500)).toThrow(/exceeds/));
});
