export type Role = "ADMIN" | "MANAGER" | "SUPPORT_AGENT" | "VIEWER";

export type Permission =
  | "case:view"
  | "case:note"
  | "case:analyze"
  | "case:assign"
  | "case:request_info"
  | "case:submit_for_approval"
  | "refund:approve"
  | "refund:reject"
  | "refund:retry"
  | "policy:view"
  | "policy:manage"
  | "policy:publish"
  | "audit:view"
  | "analytics:view"
  | "integrations:view"
  | "integrations:manage"
  | "team:view"
  | "team:manage";

const VIEW: Permission[] = [
  "case:view",
  "policy:view",
  "audit:view",
  "analytics:view",
  "integrations:view",
  "team:view",
];
const SUPPORT: Permission[] = [
  ...VIEW,
  "case:note",
  "case:analyze",
  "case:assign",
  "case:request_info",
  "case:submit_for_approval",
];
const MANAGER: Permission[] = [
  ...SUPPORT,
  "refund:approve",
  "refund:reject",
  "refund:retry",
  "policy:manage",
];
const ADMIN: Permission[] = [...MANAGER, "policy:publish", "integrations:manage", "team:manage"];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  VIEWER: new Set(VIEW),
  SUPPORT_AGENT: new Set(SUPPORT),
  MANAGER: new Set(MANAGER),
  ADMIN: new Set(ADMIN),
};

export function can(role: Role | undefined | null, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].has(permission);
}

/** Approval-tier thresholds in minor units (policy 8 & 9): >$250 manager, >$1,000 administrator. */
export function requiredApproverRole(
  amountCents: number,
  thresholds = { managerAbove: 25_000, adminAbove: 100_000 },
): Role {
  if (amountCents > thresholds.adminAbove) return "ADMIN";
  if (amountCents > thresholds.managerAbove) return "MANAGER";
  return "MANAGER"; // support agents can never execute refunds: the floor is MANAGER.
}

export function canApproveAmount(
  role: Role,
  amountCents: number,
  thresholds?: { managerAbove: number; adminAbove: number },
) {
  if (!can(role, "refund:approve")) return false;
  return requiredApproverRole(amountCents, thresholds) === "ADMIN" ? role === "ADMIN" : true;
}

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMIN: "Full access: approve any refund, publish policies, manage integrations and team.",
  MANAGER: "Approve/reject refunds up to $1,000, edit policy drafts, retry failed processing.",
  SUPPORT_AGENT:
    "Review cases, run AI analysis, add notes, request info and submit for approval. Cannot execute refunds.",
  VIEWER: "Read-only access to cases, analytics, policies and audit logs.",
};
