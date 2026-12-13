import type { CommerceOrder } from "@/lib/integrations/shopify/types";
import type { ItemCondition, RefundReason, RequestType } from "@/lib/domain/types";
import type { PolicyRules } from "@/lib/policy-engine/rules";

/** JSON-serializable snapshots stored in LangGraph state / checkpoints (dates as ISO strings). */
export interface CaseSnapshot {
  id: string;
  caseNumber: string;
  requestType: RequestType;
  reason: RefundReason;
  description: string | null;
  requestedAmount: number;
  currency: string;
  preferredResolution: string;
  returnReceived: boolean;
  evidenceCount: number;
  customerEmail: string;
  customerId: string;
  orderId: string;
  shopifyOrderId: string;
  orderNumber: string;
  orderEmail: string;
  items: {
    orderItemId: string;
    shopifyLineItemId: string;
    requestedQuantity: number;
    condition: ItemCondition;
    resolution: string;
  }[];
}

export type SerializedOrder = Omit<CommerceOrder, "orderDate" | "deliveryDate" | "customer"> & {
  orderDate: string;
  deliveryDate: string | null;
  customer: Omit<CommerceOrder["customer"], "accountCreatedAt"> & { accountCreatedAt: string };
};

export function serializeOrder(o: CommerceOrder): SerializedOrder {
  return JSON.parse(JSON.stringify(o));
}

export function reviveOrder(o: SerializedOrder): CommerceOrder {
  return {
    ...o,
    orderDate: new Date(o.orderDate),
    deliveryDate: o.deliveryDate ? new Date(o.deliveryDate) : null,
    customer: { ...o.customer, accountCreatedAt: new Date(o.customer.accountCreatedAt) },
  };
}

export interface PaymentSnapshot {
  paymentIntentId: string | null;
  chargeId: string | null;
  amount: number;
  amountRefunded: number;
  currency: string;
  refundable: boolean;
  lookupError?: string;
}

export interface CustomerHistory {
  refundRequestsLast90Days: number;
  priorDamagedClaims: number;
  chargebackCount: number;
  accountAgeDays: number;
  lifetimeOrders: number;
}

export interface PolicySnapshot {
  id: string;
  name: string;
  version: number;
  rules: PolicyRules;
  customerFacingText: string;
}

export interface TraceToolCall {
  tool: string;
  input: string;
  output: string;
}

export interface TraceEntry {
  node: string;
  startedAt: string;
  durationMs: number;
  status: "ok" | "error";
  summary: string;
  tools: TraceToolCall[];
}
