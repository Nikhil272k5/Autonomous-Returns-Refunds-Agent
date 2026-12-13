import { PageHeader } from "@/components/shared/states";
import { AnalyticsView } from "@/components/dashboard/analytics";

export default function AnalyticsPage() {
  return (
    <>
      <PageHeader title="Analytics" description="Volume, outcomes, AI performance and workload." />
      <AnalyticsView />
    </>
  );
}
