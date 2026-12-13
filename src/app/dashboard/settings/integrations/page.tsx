import { PageHeader } from "@/components/shared/states";
import { IntegrationCards } from "@/components/dashboard/integrations";
import { getSessionUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  const user = await getSessionUser();
  return (
    <>
      <PageHeader
        title="Integrations"
        description="Connection status for Shopify, Stripe, the LLM provider, email and Slack."
      />
      <IntegrationCards canManage={can(user?.role, "integrations:manage")} />
    </>
  );
}
