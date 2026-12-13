import { describe, expect, it } from "vitest";
import {
  ROLE_DESCRIPTIONS,
  ROLE_PERMISSIONS,
  can,
  canApproveAmount,
  requiredApproverRole,
  type Permission,
  type Role,
} from "@/lib/auth/permissions";

describe("RBAC", () => {
  it("only ADMIN and MANAGER can approve or reject refunds", () => {
    for (const p of ["refund:approve", "refund:reject"] as Permission[]) {
      expect(can("ADMIN", p)).toBe(true);
      expect(can("MANAGER", p)).toBe(true);
      expect(can("SUPPORT_AGENT", p)).toBe(false);
      expect(can("VIEWER", p)).toBe(false);
    }
  });

  it("support agents can review, analyze, note, request info and escalate", () => {
    for (const p of [
      "case:view",
      "case:note",
      "case:analyze",
      "case:request_info",
      "case:submit_for_approval",
      "case:assign",
    ] as Permission[])
      expect(can("SUPPORT_AGENT", p)).toBe(true);
  });

  it("viewers are read-only", () => {
    for (const p of ROLE_PERMISSIONS.VIEWER) expect(p.endsWith(":view")).toBe(true);
  });

  it("only ADMIN can publish policies, manage integrations and team", () => {
    for (const p of ["policy:publish", "integrations:manage", "team:manage"] as Permission[]) {
      expect(can("ADMIN", p)).toBe(true);
      expect(can("MANAGER", p)).toBe(false);
    }
  });

  it("denies when role is missing", () => {
    expect(can(undefined, "case:view")).toBe(false);
    expect(can(null, "case:view")).toBe(false);
  });

  it("approval tiers: managers up to $1,000, administrators above", () => {
    expect(requiredApproverRole(20_000)).toBe("MANAGER");
    expect(requiredApproverRole(25_001)).toBe("MANAGER");
    expect(requiredApproverRole(100_001)).toBe("ADMIN");
    expect(canApproveAmount("MANAGER", 100_000)).toBe(true);
    expect(canApproveAmount("MANAGER", 100_001)).toBe(false);
    expect(canApproveAmount("ADMIN", 500_000)).toBe(true);
    expect(canApproveAmount("SUPPORT_AGENT", 100)).toBe(false);
  });

  it("tier thresholds are configurable", () => {
    expect(canApproveAmount("MANAGER", 60_000, { managerAbove: 10_000, adminAbove: 50_000 })).toBe(false);
  });

  it("every role has a description", () => {
    for (const r of Object.keys(ROLE_PERMISSIONS) as Role[])
      expect(ROLE_DESCRIPTIONS[r].length).toBeGreaterThan(10);
  });
});
