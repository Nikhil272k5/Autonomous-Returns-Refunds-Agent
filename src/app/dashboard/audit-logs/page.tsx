import { PageHeader } from "@/components/shared/states";
import { AuditLogView } from "@/components/dashboard/audit-logs";

export default function AuditLogsPage() {
  return (
    <>
      <PageHeader
        title="Audit Logs"
        description="Append-only record of every sensitive action by customers, the AI agent, staff and the system."
      />
      <AuditLogView />
    </>
  );
}
