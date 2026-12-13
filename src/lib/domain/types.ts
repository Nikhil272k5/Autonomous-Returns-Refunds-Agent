/** Pure domain types shared by the policy, refund and risk engines (no DB / framework imports). */
export type RequestType =
  "REFUND_ONLY" | "RETURN_AND_REFUND" | "EXCHANGE" | "DAMAGED_ITEM" | "MISSING_ITEM" | "DUPLICATE_CHARGE";

export type RefundReason =
  | "CHANGED_MIND"
  | "WRONG_ITEM"
  | "DAMAGED_PRODUCT"
  | "NOT_AS_DESCRIBED"
  | "MISSING_ITEM"
  | "DELIVERY_ISSUE"
  | "DUPLICATE_ORDER"
  | "UNAUTHORIZED_PURCHASE"
  | "OTHER";

export type ItemCondition = "UNOPENED" | "OPENED" | "USED" | "DAMAGED" | "DEFECTIVE";
export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RefundMethod = "ORIGINAL_PAYMENT" | "STORE_CREDIT" | "MANUAL_REVIEW";

/** Reasons where the merchant is at fault: shipping is refunded, no restocking/label fee, final-sale exception applies. */
export const FAULT_REASONS: ReadonlySet<RefundReason> = new Set([
  "WRONG_ITEM",
  "DAMAGED_PRODUCT",
  "MISSING_ITEM",
  "DELIVERY_ISSUE",
]);

export const FAULT_CONDITIONS: ReadonlySet<ItemCondition> = new Set(["DAMAGED", "DEFECTIVE"]);
