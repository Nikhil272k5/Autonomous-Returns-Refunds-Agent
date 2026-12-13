import { PageHeader } from "@/components/shared/states";
import { PolicyManager } from "@/components/policies/policy-manager";
import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function PoliciesPage() {
  const user = await getSessionUser();
  return (
    <>
      <PageHeader
        title="Policy Management"
        description="Versioned return and refund rules. Every AI decision records the policy version it used."
      />
      <PolicyManager
        canManage={can(user?.role, "policy:manage")}
        canPublish={can(user?.role, "policy:publish")}
      />
    </>
  );
}
