import { z } from "zod";

export const policyRulesSchema = z.object({
  returnWindowDays: z.number().int().min(0).max(365),
  windowStartsFrom: z.enum(["DELIVERY", "ORDER"]).default("DELIVERY"),
  requireConfirmedDelivery: z.boolean(),
  finalSaleNonReturnable: z.boolean(),
  nonReturnableCategories: z.array(z.string()),
  digitalGoodsRefundable: z.boolean(),
  openedItemsReturnable: z.boolean(),
  usedItemsReturnable: z.boolean(),
  restockingFeePercent: z.number().min(0).max(100),
  restockingFeeFixedCents: z.number().int().min(0),
  returnLabelFeeCents: z.number().int().min(0),
  damageEvidenceRequiredAfterDays: z.number().int().min(0),
  missingItemEvidenceRequired: z.boolean(),
  refundShipping: z.enum(["NEVER", "ONLY_IF_FAULT", "ALWAYS"]),
  refundTax: z.boolean(),
  returnRequiredBeforeRefund: z.boolean(),
  refundMethod: z.enum(["ORIGINAL_PAYMENT", "STORE_CREDIT", "MANUAL_REVIEW"]),
  maxAutoRecommendationCents: z.number().int().min(0),
  managerApprovalAboveCents: z.number().int().min(0),
  adminApprovalAboveCents: z.number().int().min(0),
  highValueOrderCents: z.number().int().min(0),
  manualReviewOnChargeback: z.boolean(),
  maxRefundRequestsPer90Days: z.number().int().min(1),
  manualReviewCountries: z.array(z.string().length(2)),
  countryOverrides: z.array(
    z.object({
      country: z.string().length(2),
      returnWindowDays: z.number().int().min(0).max(365),
      note: z.string().max(200).optional(),
    }),
  ),
});

export type PolicyRules = z.infer<typeof policyRulesSchema>;

export const DEFAULT_POLICY_RULES: PolicyRules = {
  returnWindowDays: 30,
  windowStartsFrom: "DELIVERY",
  requireConfirmedDelivery: true,
  finalSaleNonReturnable: true,
  nonReturnableCategories: ["Gift Cards", "Intimates"],
  digitalGoodsRefundable: false,
  openedItemsReturnable: true,
  usedItemsReturnable: false,
  restockingFeePercent: 10,
  restockingFeeFixedCents: 0,
  returnLabelFeeCents: 699,
  damageEvidenceRequiredAfterDays: 7,
  missingItemEvidenceRequired: false,
  refundShipping: "ONLY_IF_FAULT",
  refundTax: true,
  returnRequiredBeforeRefund: true,
  refundMethod: "ORIGINAL_PAYMENT",
  maxAutoRecommendationCents: 25_000,
  managerApprovalAboveCents: 25_000,
  adminApprovalAboveCents: 100_000,
  highValueOrderCents: 50_000,
  manualReviewOnChargeback: true,
  maxRefundRequestsPer90Days: 3,
  manualReviewCountries: [],
  countryOverrides: [{ country: "DE", returnWindowDays: 14, note: "EU statutory withdrawal period" }],
};

/** Human-readable catalog of the default rules (shown in the policy editor and cited by the agent). */
export const RULE_CATALOG: { id: string; title: string; description: string }[] = [
  {
    id: "R01",
    title: "Standard return window",
    description: "Returns accepted within the configured number of days from delivery.",
  },
  {
    id: "R02",
    title: "Unconfirmed delivery",
    description: "Orders without confirmed delivery require manual review.",
  },
  {
    id: "R03",
    title: "Final sale",
    description: "Final sale items are non-returnable unless damaged, defective or incorrect.",
  },
  {
    id: "R04",
    title: "Digital goods",
    description: "Digital goods are non-refundable after download/activation unless legally required.",
  },
  {
    id: "R05",
    title: "Damage evidence",
    description: "Damage claims made after the evidence window require photos.",
  },
  {
    id: "R06",
    title: "Original shipping",
    description: "Original shipping is refunded only if the item was damaged, wrong or delivery failed.",
  },
  {
    id: "R07",
    title: "Restocking fee",
    description: "A restocking fee may apply to opened or used items where policy allows.",
  },
  {
    id: "R08",
    title: "Manager approval",
    description: "Refunds above the manager threshold require manager approval.",
  },
  {
    id: "R09",
    title: "Administrator approval",
    description: "Refunds above the administrator threshold require administrator approval.",
  },
  {
    id: "R10",
    title: "Prior chargebacks",
    description: "Customers with prior chargebacks require manual review.",
  },
  {
    id: "R11",
    title: "Duplicate refund",
    description: "Items that were already refunded cannot be refunded again.",
  },
  {
    id: "R12",
    title: "Refund frequency",
    description: "More refund requests than the limit in 90 days is flagged high risk / manual review.",
  },
  {
    id: "R13",
    title: "Return before refund",
    description: "Physical products must be returned (tracking required) before refund when enabled.",
  },
  {
    id: "R14",
    title: "Line-item cap",
    description: "Partial refunds never exceed the eligible line-item amount.",
  },
  {
    id: "R15",
    title: "High-value order",
    description: "Orders above the high-value threshold are routed to manual review.",
  },
  {
    id: "R16",
    title: "Country rule",
    description: "Country-specific return windows and review requirements.",
  },
];
