import type { ItemCondition, RefundReason, RequestType } from "@/lib/domain/types";
import { FAULT_CONDITIONS, FAULT_REASONS } from "@/lib/domain/types";
import type { PolicyRules } from "./rules";

export interface PolicyItemInput {
  orderItemId: string;
  title: string;
  category: string;
  quantity: number;
  refundedQuantity: number;
  requestedQuantity: number;
  unitPrice: number;
  isFinalSale: boolean;
  isDigital: boolean;
  isReturnable: boolean;
  condition: ItemCondition;
  /** For digital goods: has the file been downloaded / licence activated? */
  digitalActivated?: boolean;
}

export interface PolicyInput {
  now: Date;
  order: {
    orderDate: Date;
    deliveryDate: Date | null;
    shippingCountry: string;
    totalCents: number;
    refundedCents: number;
    trackingNumber: string | null;
    paymentRefundable: boolean;
  };
  items: PolicyItemInput[];
  request: {
    type: RequestType;
    reason: RefundReason;
    evidenceCount: number;
    requestedAmountCents: number;
    returnReceived: boolean;
  };
  customer: {
    chargebackCount: number;
    refundRequestsLast90Days: number;
  };
}

export interface RuleFinding {
  ruleId: string;
  message: string;
}

export interface ItemEligibility {
  orderItemId: string;
  eligible: boolean;
  eligibleQuantity: number;
  reasons: RuleFinding[];
  restockingFeeApplies: boolean;
}

export interface PolicyEvaluation {
  /** Rules that were evaluated and influenced the outcome (cited by the agent). */
  appliedRuleIds: string[];
  /** Conditions that make a refund impossible under policy. */
  hardBlockers: RuleFinding[];
  /** Conditions that do not block but require judgement / review. */
  softFlags: RuleFinding[];
  manualReviewRequired: boolean;
  manualReviewReasons: RuleFinding[];
  ineligibilityReasons: string[];
  eligible: boolean;
  evidenceRequired: boolean;
  missingInformation: string[];
  returnRequired: boolean;
  isFaultClaim: boolean;
  refundShipping: boolean;
  refundTax: boolean;
  restockingFeePercent: number;
  restockingFeeFixedCents: number;
  returnLabelFeeCents: number;
  refundMethod: PolicyRules["refundMethod"];
  items: ItemEligibility[];
  daysSinceDelivery: number | null;
  effectiveWindowDays: number;
  requiredApproverRole: "MANAGER" | "ADMIN";
}

const DAY = 86_400_000;

export function isFaultClaim(reason: RefundReason, type: RequestType, conditions: ItemCondition[]): boolean {
  return (
    FAULT_REASONS.has(reason) ||
    type === "DAMAGED_ITEM" ||
    type === "MISSING_ITEM" ||
    conditions.some((c) => FAULT_CONDITIONS.has(c))
  );
}

/** Deterministic policy evaluation. No I/O, no LLM. */
export function evaluatePolicy(input: PolicyInput, rules: PolicyRules): PolicyEvaluation {
  const applied = new Set<string>();
  const hardBlockers: RuleFinding[] = [];
  const softFlags: RuleFinding[] = [];
  const manual: RuleFinding[] = [];
  const missing: string[] = [];
  const block = (ruleId: string, message: string) => {
    applied.add(ruleId);
    hardBlockers.push({ ruleId, message });
  };
  const flag = (ruleId: string, message: string) => {
    applied.add(ruleId);
    softFlags.push({ ruleId, message });
  };
  const review = (ruleId: string, message: string) => {
    applied.add(ruleId);
    manual.push({ ruleId, message });
  };

  const { order, request, customer } = input;
  const conditions = input.items.map((i) => i.condition);
  const fault = isFaultClaim(request.reason, request.type, conditions);

  // --- R01 / R16: window (country override) -------------------------------------------------------
  const override = rules.countryOverrides.find((o) => o.country === order.shippingCountry);
  const effectiveWindowDays = override ? override.returnWindowDays : rules.returnWindowDays;
  if (override) applied.add("R16");
  const anchor = rules.windowStartsFrom === "DELIVERY" ? order.deliveryDate : order.orderDate;
  const daysSinceDelivery = order.deliveryDate
    ? Math.floor((input.now.getTime() - order.deliveryDate.getTime()) / DAY)
    : null;

  // --- R02: delivery must be confirmed ------------------------------------------------------------
  if (!order.deliveryDate && rules.requireConfirmedDelivery) {
    if (
      request.reason === "MISSING_ITEM" ||
      request.reason === "DELIVERY_ISSUE" ||
      request.type === "MISSING_ITEM"
    ) {
      review("R02", "Delivery is not confirmed; this claim needs carrier investigation.");
    } else {
      review("R02", "Order has no confirmed delivery date; manual review required.");
    }
  } else if (anchor) {
    const daysSinceAnchor = Math.floor((input.now.getTime() - anchor.getTime()) / DAY);
    applied.add("R01");
    // Merchant-fault claims remain valid beyond the discretionary window, but must be reviewed by a human.
    if (daysSinceAnchor > effectiveWindowDays) {
      if (fault) {
        flag(
          "R01",
          `Claim is ${daysSinceAnchor} days after delivery (window ${effectiveWindowDays}d); fault claim needs review.`,
        );
        review("R01", "Fault claim submitted outside the standard return window.");
      } else {
        block(
          "R01",
          `Outside the ${effectiveWindowDays}-day return window (${daysSinceAnchor} days since ${rules.windowStartsFrom.toLowerCase()}).`,
        );
      }
    }
  }

  // --- Payment refundable --------------------------------------------------------------------------
  if (!order.paymentRefundable)
    block("R11", "Original payment is not refundable (unpaid or already fully refunded).");

  // --- R11: duplicate / already refunded ----------------------------------------------------------
  if (order.refundedCents >= order.totalCents && order.totalCents > 0) {
    block("R11", "This order has already been fully refunded.");
  }

  // --- Per-item evaluation ------------------------------------------------------------------------
  const items: ItemEligibility[] = input.items.map((it) => {
    const reasons: RuleFinding[] = [];
    const remaining = it.quantity - it.refundedQuantity;
    const itemFault = FAULT_CONDITIONS.has(it.condition) || fault;
    if (remaining <= 0) {
      reasons.push({ ruleId: "R11", message: `${it.title} was already refunded.` });
      applied.add("R11");
    }
    if (it.requestedQuantity > remaining && remaining > 0) {
      reasons.push({
        ruleId: "R14",
        message: `Requested quantity of ${it.title} exceeds the refundable quantity (${remaining}).`,
      });
      applied.add("R14");
    }
    if (it.isFinalSale && rules.finalSaleNonReturnable && !itemFault) {
      reasons.push({ ruleId: "R03", message: `${it.title} is final sale and not returnable.` });
      applied.add("R03");
    }
    if (rules.nonReturnableCategories.includes(it.category) && !itemFault) {
      reasons.push({ ruleId: "R03", message: `Category "${it.category}" is non-returnable.` });
      applied.add("R03");
    }
    if (!it.isReturnable && !itemFault) {
      reasons.push({ ruleId: "R03", message: `${it.title} is flagged as non-returnable.` });
      applied.add("R03");
    }
    if (it.isDigital && it.digitalActivated && !rules.digitalGoodsRefundable) {
      reasons.push({
        ruleId: "R04",
        message: `${it.title} is a digital product that has been downloaded/activated.`,
      });
      applied.add("R04");
    }
    if (it.condition === "USED" && !rules.usedItemsReturnable && !itemFault) {
      reasons.push({ ruleId: "R07", message: `Used items are not accepted (${it.title}).` });
      applied.add("R07");
    }
    if (it.condition === "OPENED" && !rules.openedItemsReturnable && !itemFault) {
      reasons.push({ ruleId: "R07", message: `Opened items are not accepted (${it.title}).` });
      applied.add("R07");
    }
    const restockingFeeApplies =
      !itemFault &&
      (it.condition === "OPENED" || it.condition === "USED") &&
      (rules.restockingFeePercent > 0 || rules.restockingFeeFixedCents > 0);
    if (restockingFeeApplies) applied.add("R07");
    const eligible = reasons.length === 0;
    return {
      orderItemId: it.orderItemId,
      eligible,
      eligibleQuantity: eligible ? Math.min(it.requestedQuantity, remaining) : 0,
      reasons,
      restockingFeeApplies,
    };
  });

  const eligibleItems = items.filter((i) => i.eligible);
  if (items.length > 0 && eligibleItems.length === 0) {
    for (const i of items) for (const r of i.reasons) hardBlockers.push(r);
  }
  // Duplicate-charge claims are validated against payment history, never auto-approved.
  if (request.type === "DUPLICATE_CHARGE")
    review("R11", "Duplicate-charge claims must be verified against payment records.");

  // --- R05: evidence -------------------------------------------------------------------------------
  const claimsDamage =
    request.reason === "DAMAGED_PRODUCT" ||
    request.type === "DAMAGED_ITEM" ||
    conditions.some((c) => FAULT_CONDITIONS.has(c));
  const lateDamage = daysSinceDelivery !== null && daysSinceDelivery > rules.damageEvidenceRequiredAfterDays;
  let evidenceRequired = false;
  if (claimsDamage && (lateDamage || request.evidenceCount === 0)) {
    evidenceRequired = true;
    applied.add("R05");
    if (request.evidenceCount === 0) missing.push("Photos showing the damage or defect");
  }
  if (
    (request.reason === "MISSING_ITEM" || request.type === "MISSING_ITEM") &&
    rules.missingItemEvidenceRequired &&
    request.evidenceCount === 0
  ) {
    evidenceRequired = true;
    missing.push("Photo of the package contents / shipping label");
  }
  if (request.reason === "WRONG_ITEM" && request.evidenceCount === 0) {
    missing.push("Photo of the item received (to confirm it differs from the order)");
  }

  // --- R13: return required -------------------------------------------------------------------------
  const physical = input.items.some((i) => !i.isDigital);
  const noReturnNeeded =
    request.reason === "MISSING_ITEM" ||
    request.type === "MISSING_ITEM" ||
    request.type === "DUPLICATE_CHARGE" ||
    request.reason === "DUPLICATE_ORDER" ||
    request.reason === "UNAUTHORIZED_PURCHASE" ||
    // Photo-evidenced damage/defect: merchant bears the loss, shipping a damaged item back is not required.
    (claimsDamage && request.evidenceCount > 0);
  const returnRequired =
    rules.returnRequiredBeforeRefund && physical && !request.returnReceived && !noReturnNeeded;
  if (returnRequired) applied.add("R13");

  // --- R10 / R12 / R15: risk-driven manual review ---------------------------------------------------
  if (rules.manualReviewOnChargeback && customer.chargebackCount > 0) {
    review("R10", `Customer has ${customer.chargebackCount} prior chargeback(s).`);
  }
  if (customer.refundRequestsLast90Days > rules.maxRefundRequestsPer90Days) {
    review(
      "R12",
      `${customer.refundRequestsLast90Days} refund requests in 90 days (limit ${rules.maxRefundRequestsPer90Days}).`,
    );
  }
  if (order.totalCents >= rules.highValueOrderCents) {
    review("R15", "High-value order exceeds the review threshold.");
  }
  if (rules.manualReviewCountries.includes(order.shippingCountry)) {
    review("R16", `Orders shipping to ${order.shippingCountry} require manual review.`);
  }
  if (request.reason === "UNAUTHORIZED_PURCHASE")
    review("R10", "Unauthorized-purchase claims require payment-fraud review.");
  if (request.requestedAmountCents > order.totalCents - order.refundedCents) {
    flag("R14", "Requested amount exceeds the remaining refundable amount; it will be capped.");
  }

  // --- R08 / R09: approval tier ---------------------------------------------------------------------
  const requiredApproverRole =
    request.requestedAmountCents > rules.adminApprovalAboveCents ? "ADMIN" : "MANAGER";
  if (request.requestedAmountCents > rules.adminApprovalAboveCents) applied.add("R09");
  else if (request.requestedAmountCents > rules.managerApprovalAboveCents) applied.add("R08");

  // --- R06 / tax / method -----------------------------------------------------------------------------
  const refundShipping =
    rules.refundShipping === "ALWAYS" || (rules.refundShipping === "ONLY_IF_FAULT" && fault);
  applied.add("R06");

  return {
    appliedRuleIds: [...applied].sort(),
    hardBlockers: dedupe(hardBlockers),
    softFlags,
    manualReviewRequired: manual.length > 0,
    manualReviewReasons: manual,
    ineligibilityReasons: dedupe(hardBlockers).map((b) => b.message),
    eligible: hardBlockers.length === 0,
    evidenceRequired,
    missingInformation: missing,
    returnRequired,
    isFaultClaim: fault,
    refundShipping,
    refundTax: rules.refundTax,
    restockingFeePercent: rules.restockingFeePercent,
    restockingFeeFixedCents: rules.restockingFeeFixedCents,
    returnLabelFeeCents: rules.returnLabelFeeCents,
    refundMethod: rules.refundMethod,
    items,
    daysSinceDelivery,
    effectiveWindowDays,
    requiredApproverRole,
  };
}

function dedupe(findings: RuleFinding[]): RuleFinding[] {
  const seen = new Set<string>();
  return findings.filter((f) => {
    const k = `${f.ruleId}:${f.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
