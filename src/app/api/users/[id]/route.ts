import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { AppError, notFound } from "@/lib/errors";
import { parseBody, route } from "@/lib/api";
import { roleChangeSchema } from "@/lib/validation";

export const PATCH = route<{ id: string }>({ permission: "team:manage" }, async (req, ctx, { id }) => {
  const body = await parseBody(req, roleChangeSchema);
  const target = await db.user.findUnique({ where: { id } });
  if (!target) throw notFound("User");
  // Prevent lock-out: admins cannot demote or deactivate themselves.
  if (id === ctx.user!.id && ((body.role && body.role !== "ADMIN") || body.isActive === false))
    throw new AppError("INVALID_STATE", "You cannot change your own role or deactivate your own account");
  const updated = await db.user.update({
    where: { id },
    data: {
      ...(body.role ? { role: body.role } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    },
  });
  await audit({
    correlationId: ctx.correlationId,
    actor: { type: "USER", id: ctx.user!.id },
    action: body.role && body.role !== target.role ? "ROLE_CHANGED" : "USER_UPDATED",
    entityType: "User",
    entityId: id,
    previous: { role: target.role, isActive: target.isActive },
    next: { role: updated.role, isActive: updated.isActive },
  });
  return { user: { id: updated.id, role: updated.role, isActive: updated.isActive } };
});
