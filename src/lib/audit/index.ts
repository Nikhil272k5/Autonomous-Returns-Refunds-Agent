import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";
import { db } from "@/lib/db";

export type AuditActor =
  | { type: "CUSTOMER"; id?: string | null }
  | { type: "AI_AGENT"; id?: string | null }
  | { type: "USER"; id: string }
  | { type: "SYSTEM"; id?: string | null };

export interface AuditInput {
  correlationId: string;
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId: string;
  previous?: unknown;
  next?: unknown;
  metadata?: Record<string, unknown>;
  status?: "SUCCESS" | "FAILURE";
}

const SENSITIVE_KEYS = /(secret|token|password|apikey|api_key|authorization|accesstoken)/i;

/** Strip anything that looks like a credential before it reaches the audit table. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SENSITIVE_KEYS.test(k) ? "[REDACTED]" : redact(v),
      ]),
    );
  }
  return value;
}

const toJson = (v: unknown) => (v === undefined ? undefined : (redact(v) as Prisma.InputJsonValue));

/** Append-only: only `create` is ever used. A DB trigger additionally blocks UPDATE/DELETE. */
export async function audit(input: AuditInput, client: Db = db) {
  return client.auditLog.create({
    data: {
      correlationId: input.correlationId,
      actorType: input.actor.type,
      actorId: input.actor.id ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      previousValueJson: toJson(input.previous),
      newValueJson: toJson(input.next),
      metadataJson: toJson(input.metadata),
      status: input.status ?? "SUCCESS",
    },
  });
}
