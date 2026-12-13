import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseQuery, route } from "@/lib/api";
import { auditQuerySchema } from "@/lib/validation";

export const GET = route({ permission: "audit:view" }, async (req) => {
  const q = parseQuery(req, auditQuerySchema);
  const where: Prisma.AuditLogWhereInput = {
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.entityId ? { entityId: q.entityId } : {}),
    ...(q.actorType ? { actorType: q.actorType } : {}),
    ...(q.action ? { action: { contains: q.action, mode: "insensitive" } } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.correlationId ? { correlationId: q.correlationId } : {}),
  };
  const [total, logs] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const ids = [...new Set(logs.filter((l) => l.actorType === "USER" && l.actorId).map((l) => l.actorId!))];
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  return {
    total,
    page: q.page,
    pageSize: q.pageSize,
    logs: logs.map((l) => ({ ...l, actorName: l.actorId ? (names.get(l.actorId) ?? null) : null })),
  };
});
