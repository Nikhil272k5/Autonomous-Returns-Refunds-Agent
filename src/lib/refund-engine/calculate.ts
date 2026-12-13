/**
 * Deterministic refund math. All amounts are integers in minor units.
 * The LLM never computes money: it only explains the result of this function.
 */
export interface CalcItem {
  orderItemId: string;
  title: string;
  unitPrice: number;
  eligibleQuantity: number;
  restockingFeeApplies: boolean;
}

export interface CalcInput {
  items: CalcItem[];
  order: {
    subtotalCents: number; // pre-discount sum of line items
    taxCents: number;
    shippingCents: number;
    discountCents: number;
    totalCents: number; // what the customer paid
    refundedCents: number; // already refunded
  };
  refundShipping: boolean;
  refundTax: boolean;
  restockingFeePercent: number;
  restockingFeeFixedCents: number;
  /** Deducted when the customer ships the item back on a merchant-provided label and the claim is not a fault claim. */
  returnLabelFeeCents: number;
  chargeReturnLabel: boolean;
  /** Customer requested amount (cap). Pass null for "no cap". */
  requestedAmountCents: number | null;
}

export interface RefundCalculation {
  itemSubtotal: number;
  discounts: number;
  tax: number;
  shipping: number;
  restockingFee: number;
  returnLabelFee: number;
  grossBeforeDeductions: number;
  calculatedTotal: number;
  previousRefunded: number;
  maximumRefundable: number;
  finalRefund: number;
  cappedBy: "NONE" | "MAX_REFUNDABLE" | "REQUESTED_AMOUNT" | "ZERO_ELIGIBLE";
  lines: { orderItemId: string; title: string; quantity: number; amount: number }[];
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

export function calculateRefund(input: CalcInput): RefundCalculation {
  const { order } = input;
  const lines = input.items
    .filter((i) => i.eligibleQuantity > 0)
    .map((i) => ({
      orderItemId: i.orderItemId,
      title: i.title,
      quantity: i.eligibleQuantity,
      amount: i.unitPrice * i.eligibleQuantity,
    }));

  const itemSubtotal = lines.reduce((s, l) => s + l.amount, 0);
  const maximumRefundable = Math.max(0, order.totalCents - order.refundedCents);

  if (itemSubtotal === 0) {
    return {
      itemSubtotal: 0,
      discounts: 0,
      tax: 0,
      shipping: 0,
      restockingFee: 0,
      returnLabelFee: 0,
      grossBeforeDeductions: 0,
      calculatedTotal: 0,
      previousRefunded: order.refundedCents,
      maximumRefundable,
      finalRefund: 0,
      cappedBy: "ZERO_ELIGIBLE",
      lines,
    };
  }

  // Share of the order being refunded (by pre-discount merchandise value).
  const share = order.subtotalCents > 0 ? clamp(itemSubtotal / order.subtotalCents, 0, 1) : 0;
  const discounts = Math.round(order.discountCents * share);
  const netItems = itemSubtotal - discounts;
  const tax = input.refundTax ? Math.round(order.taxCents * share) : 0;
  const shipping = input.refundShipping ? Math.round(order.shippingCents * share) : 0;

  const feeBase = input.items
    .filter((i) => i.restockingFeeApplies && i.eligibleQuantity > 0)
    .reduce((s, i) => s + i.unitPrice * i.eligibleQuantity, 0);
  const feeBaseNet =
    feeBase - Math.round(order.discountCents * (order.subtotalCents > 0 ? feeBase / order.subtotalCents : 0));
  const restockingFee =
    feeBase > 0
      ? Math.round((feeBaseNet * clamp(input.restockingFeePercent, 0, 100)) / 100) +
        input.restockingFeeFixedCents
      : 0;
  const returnLabelFee = input.chargeReturnLabel ? input.returnLabelFeeCents : 0;

  const grossBeforeDeductions = netItems + tax + shipping;
  const calculatedTotal = Math.max(0, grossBeforeDeductions - restockingFee - returnLabelFee);

  let finalRefund = calculatedTotal;
  let cappedBy: RefundCalculation["cappedBy"] = "NONE";
  if (
    input.requestedAmountCents !== null &&
    input.requestedAmountCents >= 0 &&
    finalRefund > input.requestedAmountCents
  ) {
    finalRefund = input.requestedAmountCents;
    cappedBy = "REQUESTED_AMOUNT";
  }
  if (finalRefund > maximumRefundable) {
    finalRefund = maximumRefundable;
    cappedBy = "MAX_REFUNDABLE";
  }

  return {
    itemSubtotal,
    discounts,
    tax,
    shipping,
    restockingFee,
    returnLabelFee,
    grossBeforeDeductions,
    calculatedTotal,
    previousRefunded: order.refundedCents,
    maximumRefundable,
    finalRefund,
    cappedBy,
    lines,
  };
}

/** Guard used by every execution path: amount must be positive and within the refundable balance. */
export function assertRefundable(amountCents: number, maximumRefundable: number): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0)
    throw new Error("Refund amount must be a positive integer");
  if (amountCents > maximumRefundable)
    throw new Error("Refund amount exceeds the remaining refundable balance");
}
