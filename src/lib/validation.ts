import { z } from "zod";
import { policyRulesSchema } from "@/lib/policy-engine/rules";

export const REQUEST_TYPES = [
  "REFUND_ONLY",
  "RETURN_AND_REFUND",
  "EXCHANGE",
  "DAMAGED_ITEM",
  "MISSING_ITEM",
  "DUPLICATE_CHARGE",
] as const;
export const REASONS = [
  "CHANGED_MIND",
  "WRONG_ITEM",
  "DAMAGED_PRODUCT",
  "NOT_AS_DESCRIBED",
  "MISSING_ITEM",
  "DELIVERY_ISSUE",
  "DUPLICATE_ORDER",
  "UNAUTHORIZED_PURCHASE",
  "OTHER",
] as const;
export const CONDITIONS = ["UNOPENED", "OPENED", "USED", "DAMAGED", "DEFECTIVE"] as const;
export const STATUSES = [
  "RECEIVED",
  "UNDER_REVIEW",
  "MORE_INFO_NEEDED",
  "PENDING_HUMAN_APPROVAL",
  "APPROVED",
  "REFUND_PROCESSING",
  "PROCESSING_FAILED",
  "REFUNDED",
  "REJECTED",
  "CLOSED",
] as const;

const email = z.string().trim().toLowerCase().email().max(254);
const orderNumber = z
  .string()
  .trim()
  .min(3)
  .max(20)
  .regex(/^#?[A-Za-z0-9-]+$/, "Invalid order number");

export const lookupOrderSchema = z.object({ orderNumber, email });

export const createCaseSchema = z.object({
  orderNumber,
  email,
  requestType: z.enum(REQUEST_TYPES),
  reason: z.enum(REASONS),
  description: z.string().trim().max(2000).optional(),
  preferredResolution: z.enum(["ORIGINAL_PAYMENT", "STORE_CREDIT", "EXCHANGE"]).default("ORIGINAL_PAYMENT"),
  consent: z.literal(true, { error: "You must accept the privacy notice" }),
  items: z
    .array(
      z.object({
        shopifyLineItemId: z.string().min(1).max(100),
        quantity: z.number().int().min(1).max(100),
        condition: z.enum(CONDITIONS),
      }),
    )
    .min(1)
    .max(20),
  evidenceIds: z.array(z.string().min(1).max(40)).max(6).default([]),
});

export const customerMessageSchema = z.object({ body: z.string().trim().min(1).max(2000) });

const cents = z.number().int().min(0).max(100_000_000);

export const approveSchema = z.object({
  amount: cents.optional(),
  modifiedAmountReason: z.string().trim().max(500).optional(),
  note: z.string().trim().max(1000).optional(),
  confirmed: z.boolean(),
  riskAcknowledged: z.boolean().optional(),
});
export const partialApproveSchema = approveSchema.extend({ amount: cents.positive() });
export const rejectSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
  customerMessage: z.string().trim().max(2000).optional(),
});
export const requestInfoSchema = z.object({ message: z.string().trim().min(5).max(1500) });
export const assignSchema = z.object({
  assigneeId: z.string().nullable(),
  caseIds: z.array(z.string()).min(1).max(200).optional(),
});
export const noteSchema = z.object({ body: z.string().trim().min(1).max(4000) });
export const escalateSchema = z.object({ reason: z.string().trim().min(5).max(500) });
export const patchCaseSchema = z.object({
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  status: z.enum(["CLOSED"]).optional(),
  returnReceived: z.boolean().optional(),
});

export const caseListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(STATUSES).optional(),
  reason: z.enum(REASONS).optional(),
  risk: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  recommendation: z
    .enum(["APPROVE", "PARTIAL_APPROVE", "REJECT", "REQUEST_MORE_INFO", "MANUAL_REVIEW", "RETURN_REQUIRED"])
    .optional(),
  approval: z.enum(["PENDING", "APPROVED", "REJECTED", "NONE"]).optional(),
  shopifyStatus: z.string().max(40).optional(),
  assignee: z.string().max(40).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  minAmount: z.coerce.number().int().min(0).optional(),
  maxAmount: z.coerce.number().int().min(0).optional(),
  sort: z.enum(["createdAt", "requestedAmount", "status"]).default("createdAt"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(15),
});

export const policyCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  structuredRules: policyRulesSchema,
  customerFacingText: z.string().max(20000).default(""),
  effectiveFrom: z.string().datetime().nullable().optional(),
  cloneFromId: z.string().optional(),
});
export const policyPatchSchema = policyCreateSchema.partial().omit({ cloneFromId: true });

export const auditQuerySchema = z.object({
  entityType: z.string().max(40).optional(),
  entityId: z.string().max(60).optional(),
  actorType: z.enum(["CUSTOMER", "AI_AGENT", "USER", "SYSTEM"]).optional(),
  action: z.string().max(60).optional(),
  status: z.enum(["SUCCESS", "FAILURE"]).optional(),
  correlationId: z.string().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

export const loginSchema = z.object({ email, password: z.string().min(1).max(200) });
export const inviteSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email,
  role: z.enum(["ADMIN", "MANAGER", "SUPPORT_AGENT", "VIEWER"]),
});
export const roleChangeSchema = z.object({
  role: z.enum(["ADMIN", "MANAGER", "SUPPORT_AGENT", "VIEWER"]).optional(),
  isActive: z.boolean().optional(),
});
