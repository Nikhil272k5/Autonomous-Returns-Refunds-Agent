"use client";

import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/shared/badges";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { actionLabel } from "@/components/shared/timeline";
import { titleCase } from "@/lib/utils";

interface Log {
  id: string;
  createdAt: string;
  correlationId: string;
  actorType: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  previousValueJson: unknown;
  newValueJson: unknown;
  metadataJson: unknown;
  status: string;
}

export function AuditLogView() {
  const [f, setF] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams({
    page: String(page),
    pageSize: "25",
    ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)),
  }).toString();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["audit", qs],
    queryFn: () => api<{ total: number; logs: Log[]; pageSize: number }>(`/api/audit-logs?${qs}`),
    placeholderData: (p) => p,
  });
  const set = (k: string, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Input
          aria-label="Action"
          placeholder="Action contains…"
          value={f.action ?? ""}
          onChange={(e) => set("action", e.target.value)}
        />
        <Select
          aria-label="Actor type"
          value={f.actorType ?? ""}
          onChange={(e) => set("actorType", e.target.value)}
        >
          <option value="">Any actor</option>
          {["CUSTOMER", "AI_AGENT", "USER", "SYSTEM"].map((a) => (
            <option key={a} value={a}>
              {titleCase(a)}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Entity type"
          value={f.entityType ?? ""}
          onChange={(e) => set("entityType", e.target.value)}
        >
          <option value="">Any entity</option>
          {["RefundCase", "Policy", "User", "Integration", "Order"].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </Select>
        <Select aria-label="Outcome" value={f.status ?? ""} onChange={(e) => set("status", e.target.value)}>
          <option value="">Any outcome</option>
          <option value="SUCCESS">Success</option>
          <option value="FAILURE">Failure</option>
        </Select>
        <Input
          aria-label="Correlation ID"
          placeholder="Correlation / run ID"
          value={f.correlationId ?? ""}
          onChange={(e) => set("correlationId", e.target.value)}
        />
      </Card>
      <p className="text-xs text-slate-600">
        Append-only: the database rejects UPDATE, DELETE and TRUNCATE on audit records.
      </p>

      {error ? (
        <ErrorState message="Couldn't load audit logs." onRetry={() => void refetch()} />
      ) : isLoading ? (
        <Skeleton className="h-96" />
      ) : !data?.logs.length ? (
        <EmptyState title="No audit entries match" />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <caption className="sr-only">Audit log</caption>
              <thead className="border-b border-slate-200 bg-slate-50 text-xs tracking-wide text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">Actor</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Entity</th>
                  <th className="px-3 py-3">Correlation</th>
                  <th className="px-3 py-3">Result</th>
                  <th className="px-3 py-3">
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.logs.map((l) => (
                  <Fragment key={l.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">
                        {new Date(l.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          tone={
                            l.actorType === "AI_AGENT"
                              ? "purple"
                              : l.actorType === "USER"
                                ? "blue"
                                : l.actorType === "CUSTOMER"
                                  ? "green"
                                  : "slate"
                          }
                        >
                          {titleCase(l.actorType)}
                        </Badge>
                        <span className="ml-2 text-xs text-slate-600">
                          {l.actorName ?? l.actorId?.slice(0, 10) ?? ""}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-medium">{actionLabel(l.action)}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-700">
                        {l.entityType}
                        <br />
                        <span className="font-mono">{l.entityId.slice(0, 14)}</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600">
                        {l.correlationId.slice(0, 18)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={l.status === "SUCCESS" ? "green" : "red"}>{l.status}</Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-expanded={open === l.id}
                          onClick={() => setOpen(open === l.id ? null : l.id)}
                        >
                          {open === l.id ? "Hide" : "Details"}
                        </Button>
                      </td>
                    </tr>
                    {open === l.id && (
                      <tr className="bg-slate-50">
                        <td colSpan={7} className="px-3 py-3">
                          <div className="grid gap-3 md:grid-cols-3">
                            {(
                              [
                                ["Previous value", l.previousValueJson],
                                ["New value", l.newValueJson],
                                ["Metadata (session / IP)", l.metadataJson],
                              ] as const
                            ).map(([t, v]) => (
                              <div key={t}>
                                <p className="mb-1 text-xs font-semibold text-slate-600 uppercase">{t}</p>
                                <pre className="max-h-48 overflow-auto rounded bg-white p-2 text-xs ring-1 ring-slate-200">
                                  {v == null ? "—" : JSON.stringify(v, null, 2)}
                                </pre>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-700">
            <span>
              {data.total} entries · page {page} of {pages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="h-4 w-4" /> Prev
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
