import { PageHeader } from "@/components/shared/states";
import { Overview } from "@/components/dashboard/overview";

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        description="Refund operations at a glance. Every refund requires human approval."
      />
      <Overview />
    </>
  );
}
