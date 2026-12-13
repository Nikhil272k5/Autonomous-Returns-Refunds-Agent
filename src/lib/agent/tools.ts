import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { daysBetween } from "@/lib/utils";
import { shopify } from "@/lib/integrations/shopify";
import { stripe } from "@/lib/integrations/stripe";
import { policyRulesSchema, type PolicyRules } from "@/lib/policy-engine/rules";
import { evaluatePolicy, type PolicyEvaluation } from "@/lib/policy-engine/evaluate";
import { calculateRefund, type RefundCalculation } from "@/lib/refund-engine/calculate";
import { assessRisk, type RiskAssessment } from "@/lib/refund-engine/risk";
import { detectPromptInjection } from "@/lib/security/sanitize";
import { reviveOrder, serializeOrder } from "./types";
import type {
  CaseSnapshot,
  CustomerHistory,
  PaymentSnapshot,
  PolicySnapshot,
  SerializedOrder,
} from "./types";

/**
 * ALLOWLISTED, TYPED agent tools. Every tool is read-only or pure.
 * There is intentionally NO tool here that moves money, writes to Shopify, or queries arbitrary data:
 * refund execution lives in the approval-gated executor (src/lib/cases/executor.ts), which the model cannot reach.
 */
export const TOOL_ALLOWLIST = [
  "load_case",
  "fetch_shopify_order",
  "fetch_payment",
  "fetch_customer_history",
  "fetch_active_policy",
  "evaluate_policy",
  "calculate_refund",
  "assess_risk",
] as const;
export type ToolName = (typeof TOOL_ALLOWLIST)[number];

export async function loadCaseTool(caseId: string): Promise<CaseSnapshot> {
  const c = await db.refundCase.findUnique({
    where: { id: caseId },
    include: { customer: true, order: true, items: true, evidence: true },
  });
  if (!c) throw notFound("Case");
  return {
    id: c.id,
    caseNumber: c.caseNumber,
    requestType: c.requestType,
    reason: c.reason,
    description: c.customerDescription,
    requestedAmount: c.requestedAmount,
    currency: c.currency,
    preferredResolution: c.preferredResolution,
    returnReceived: !!c.returnReceivedAt,
    evidenceCount: c.evidence.length,
    customerEmail: c.customer.email,
    customerId: c.customerId,
    orderId: c.orderId,
    shopifyOrderId: c.order.shopifyOrderId,
    orderNumber: c.order.orderNumber,
    orderEmail: c.customer.email,
    items: await Promise.all(
      c.items.map(async (i) => {
        const oi = await db.orderItem.findUniqueOrThrow({ where: { id: i.orderItemId } });
        return {
          orderItemId: i.orderItemId,
          shopifyLineItemId: oi.shopifyLineItemId,
          requestedQuantity: i.requestedQuantity,
          condition: i.itemCondition,
          resolution: i.requestedResolution,
        };
      }),
    ),
  };
}

export async function fetchShopifyOrderTool(shopifyOrderId: string): Promise<SerializedOrder> {
  const order = await shopify().getOrderById(shopifyOrderId);
  if (!order) throw notFound("Shopify order");
  return serializeOrder(order);
}

export async function fetchPaymentTool(order: SerializedOrder): Promise<PaymentSnapshot> {
  if (!order.stripePaymentIntentId) {
    return {
      paymentIntentId: null,
      chargeId: null,
      amount: 0,
      amountRefunded: 0,
      currency: order.currency,
      refundable: false,
      lookupError: "No Stripe payment reference on order",
    };
  }
  try {
    const p = await stripe().getPayment(order.stripePaymentIntentId);
    return {
      paymentIntentId: p.paymentIntentId,
      chargeId: p.chargeId,
      amount: p.amount,
      amountRefunded: p.amountRefunded,
      currency: p.currency.toUpperCase(),
      refundable: p.refundable,
    };
  } catch (e) {
    return {
      paymentIntentId: order.stripePaymentIntentId,
      chargeId: order.stripeChargeId,
      amount: 0,
      amountRefunded: 0,
      currency: order.currency,
      refundable: false,
      lookupError: e instanceof Error ? e.message : "Payment lookup failed",
    };
  }
}

export async function fetchCustomerHistoryTool(
  customerId: string,
  excludeCaseId: string,
  now = new Date(),
): Promise<CustomerHistory> {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const [customer, recent, damaged] = await Promise.all([
    db.customer.findUniqueOrThrow({ where: { id: customerId } }),
    db.refundCase.count({ where: { customerId, id: { not: excludeCaseId }, createdAt: { gte: since } } }),
    db.refundCase.count({ where: { customerId, id: { not: excludeCaseId }, reason: "DAMAGED_PRODUCT" } }),
  ]);
  return {
    // +1 counts the case being assessed.
    refundRequestsLast90Days: recent + 1,
    priorDamagedClaims: damaged,
    chargebackCount: customer.chargebackCount,
    accountAgeDays: daysBetween(customer.accountCreatedAt, now),
    lifetimeOrders: customer.totalOrders,
  };
}

export async function fetchActivePolicyTool(now = new Date()): Promise<PolicySnapshot> {
  const policy = await db.policy.findFirst({
    where: { status: "PUBLISHED", OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }] },
    orderBy: [{ version: "desc" }],
  });
  if (!policy) throw notFound("Published policy");
  return {
    id: policy.id,
    name: policy.name,
    version: policy.version,
    rules: policyRulesSchema.parse(policy.structuredRulesJson),
    customerFacingText: policy.customerFacingText,
  };
}

export function evaluatePolicyTool(args: {
  caseSnap: CaseSnapshot;
  order: SerializedOrder;
  payment: PaymentSnapshot;
  history: CustomerHistory;
  rules: PolicyRules;
  now?: Date;
}): PolicyEvaluation {
  const order = reviveOrder(args.order);
  const { caseSnap, payment, history } = args;
  return evaluatePolicy(
    {
      now: args.now ?? new Date(),
      order: {
        orderDate: order.orderDate,
        deliveryDate: order.deliveryDate,
        shippingCountry: order.shippingCountry,
        totalCents: order.totalAmount,
        refundedCents: Math.max(order.refundedAmount, payment.amountRefunded),
        trackingNumber: order.trackingNumber,
        paymentRefundable: payment.refundable,
      },
      items: caseSnap.items.map((ci) => {
        const oi = order.items.find((x) => x.shopifyLineItemId === ci.shopifyLineItemId)!;
        return {
          orderItemId: ci.orderItemId,
          title: oi.title,
          category: oi.productCategory,
          quantity: oi.quantity,
          refundedQuantity: oi.refundedQuantity,
          requestedQuantity: ci.requestedQuantity,
          unitPrice: oi.unitPrice,
          isFinalSale: oi.isFinalSale,
          isDigital: oi.isDigital,
          isReturnable: oi.isReturnable,
          condition: ci.condition,
          digitalActivated: oi.isDigital,
        };
      }),
      request: {
        type: caseSnap.requestType,
        reason: caseSnap.reason,
        evidenceCount: caseSnap.evidenceCount,
        requestedAmountCents: caseSnap.requestedAmount,
        returnReceived: caseSnap.returnReceived,
      },
      customer: {
        chargebackCount: history.chargebackCount,
        refundRequestsLast90Days: history.refundRequestsLast90Days,
      },
    },
    args.rules,
  );
}

export function calculateRefundTool(args: {
  caseSnap: CaseSnapshot;
  order: SerializedOrder;
  payment: PaymentSnapshot;
  evaluation: PolicyEvaluation;
}): RefundCalculation {
  const order = reviveOrder(args.order);
  const { caseSnap, evaluation, payment } = args;
  const chargeLabel =
    !evaluation.isFaultClaim &&
    caseSnap.requestType === "RETURN_AND_REFUND" &&
    caseSnap.reason === "CHANGED_MIND";
  return calculateRefund({
    items: evaluation.items.map((ie) => {
      const oi = order.items.find(
        (x) =>
          x.shopifyLineItemId ===
          caseSnap.items.find((c) => c.orderItemId === ie.orderItemId)!.shopifyLineItemId,
      )!;
      return {
        orderItemId: ie.orderItemId,
        title: oi.title,
        unitPrice: oi.unitPrice,
        eligibleQuantity: ie.eligibleQuantity,
        restockingFeeApplies: ie.restockingFeeApplies,
      };
    }),
    order: {
      subtotalCents: order.subtotalAmount,
      taxCents: order.taxAmount,
      shippingCents: order.shippingAmount,
      discountCents: order.discountAmount,
      totalCents: payment.amount > 0 ? payment.amount : order.totalAmount,
      refundedCents: Math.max(order.refundedAmount, payment.amountRefunded),
    },
    refundShipping: evaluation.refundShipping,
    refundTax: evaluation.refundTax,
    restockingFeePercent: evaluation.restockingFeePercent,
    restockingFeeFixedCents: evaluation.restockingFeeFixedCents,
    returnLabelFeeCents: evaluation.returnLabelFeeCents,
    chargeReturnLabel: chargeLabel,
    requestedAmountCents: null,
  });
}

export function assessRiskTool(args: {
  caseSnap: CaseSnapshot;
  order: SerializedOrder;
  history: CustomerHistory;
  rules: PolicyRules;
  emailMatchesOrder: boolean;
}): RiskAssessment {
  const { caseSnap, order, history, rules } = args;
  return assessRisk({
    refundRequestsLast90Days: history.refundRequestsLast90Days,
    maxRefundRequestsPer90Days: rules.maxRefundRequestsPer90Days,
    chargebackCount: history.chargebackCount,
    accountAgeDays: history.accountAgeDays,
    requestedAmountCents: caseSnap.requestedAmount,
    orderTotalCents: order.totalAmount,
    highValueOrderCents: rules.highValueOrderCents,
    priorDamagedClaims: history.priorDamagedClaims,
    currentReasonIsDamaged: caseSnap.reason === "DAMAGED_PRODUCT",
    emailMatchesOrder: args.emailMatchesOrder,
    alreadyRefundedAmountCents: order.refundedAmount,
    promptInjectionDetected: detectPromptInjection(caseSnap.description),
    lifetimeOrders: history.lifetimeOrders,
  });
}
