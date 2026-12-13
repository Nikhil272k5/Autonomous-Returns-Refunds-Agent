import { PageHeader } from "@/components/shared/states";
import { TeamManager } from "@/components/dashboard/team";
import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const user = await getSessionUser();
  return (
    <>
      <PageHeader title="Team & Roles" description="Manage who can review and approve refunds." />
      <TeamManager canManage={can(user?.role, "team:manage")} meId={user?.id ?? ""} />
    </>
  );
}
