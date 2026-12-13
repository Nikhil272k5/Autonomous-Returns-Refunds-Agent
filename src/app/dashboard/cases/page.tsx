import { PageHeader } from "@/components/shared/states";
import { CasesTable } from "@/components/cases/cases-table";
import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function CasesPage() {
  const user = await getSessionUser();
  const staff = await db.user.findMany({
    where: { isActive: true, role: { in: ["SUPPORT_AGENT", "MANAGER", "ADMIN"] } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <PageHeader
        title="Refund Cases"
        description="Search, filter and assign incoming return and refund requests."
      />
      <CasesTable staff={staff} canAssign={can(user?.role, "case:assign")} />
    </>
  );
}
