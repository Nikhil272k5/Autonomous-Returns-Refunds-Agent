"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Search, UserPlus } from "lucide-react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/controls";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/card";
import {
  CasePriorityBadge,
  DecisionBadge,
  INTERNAL_STATUS_LABEL,
  MoneyDisplay,
  RiskBadge,
  StatusBadge,
} from "@/components/shared/badges";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { titleCase } from "@/lib/utils";

interface Row {
  id: string;
  caseNumber: string;
  createdAt: string;
  status: string;
  priority: string;
  requestType: string;
  reason: string;
  requestedAmount: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  orderNumber: string;
  shopifyStatus: string;
  assignedUser: { id: string; name: string } | null;
  aiDecision: string | null;
  riskLevel: string | null;
}
interface Result {
  total: number;
  page: number;
  pageSize: number;
  items: Row[];
}

const REASONS = [
  "CHANGED_MIND",
  "WRONG_ITEM",
  "DAMAGED_PRODUCT",
  "NOT_AS_DESCRIBED",
  "MISSING_ITEM",
  "DELIVERY_ISSUE",
  "DUPLICATE_ORDER",
  "UNAUTHORIZED_PURCHASE",
  "OTHER",
];
const DECISIONS = [
  "APPROVE",
  "PARTIAL_APPROVE",
  "REJECT",
  "REQUEST_MORE_INFO",
  "MANUAL_REVIEW",
  "RETURN_REQUIRED",
];
type Filters = Record<string, string>;

function SortIcon({ active, dir }: { active: boolean; dir: string }) {
  if (!active) return null;
  return dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
}

export function CasesTable({
  staff,
  canAssign,
}: {
  staff: { id: string; name: string }[];
  canAssign: boolean;
}) {
  const qc = useQueryClient();
  const [filters, setFilters] = useState<Filters>({});
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ key: "createdAt", dir: "desc" });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkAssignee, setBulkAssignee] = useState("");

  const qs = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "12", sort: sort.key, dir: sort.dir });
    const all: Filters = { ...filters, q: search };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return p.toString();
  }, [filters, search, sort, page]);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["cases", qs],
    queryFn: () => api<Result>(`/api/cases?${qs}`),
    placeholderData: (p) => p,
  });

  const set = (k: string, v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  const toggleSort = (key: string) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  async function bulkAssign() {
    try {
      for (const id of selected)
        await api(`/api/cases/${id}/assign`, {
          method: "POST",
          json: { assigneeId: bulkAssignee === "none" ? null : bulkAssignee },
        });
      toast.success(`Assigned ${selected.size} case(s)`);
      setSelected(new Set());
      await qc.invalidateQueries({ queryKey: ["cases"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Assignment failed");
    }
  }

  const filterQs = new URLSearchParams(
    Object.entries({ ...filters, q: search }).filter(([, v]) => v) as [string, string][],
  ).toString();

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search
              className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-500"
              aria-hidden
            />
            <Input
              aria-label="Search cases"
              className="pl-9"
              placeholder="Case ID, order #, customer, email…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            aria-label="Status"
            value={filters.status ?? ""}
            onChange={(e) => set("status", e.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(INTERNAL_STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Reason"
            value={filters.reason ?? ""}
            onChange={(e) => set("reason", e.target.value)}
          >
            <option value="">All reasons</option>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Risk level"
            value={filters.risk ?? ""}
            onChange={(e) => set("risk", e.target.value)}
          >
            <option value="">Any risk</option>
            {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </Select>
          <Select
            aria-label="AI recommendation"
            value={filters.recommendation ?? ""}
            onChange={(e) => set("recommendation", e.target.value)}
          >
            <option value="">Any AI recommendation</option>
            {DECISIONS.map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Approval state"
            value={filters.approval ?? ""}
            onChange={(e) => set("approval", e.target.value)}
          >
            <option value="">Any approval state</option>
            <option value="PENDING">Pending approval</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="NONE">Not yet submitted</option>
          </Select>
          <Select
            aria-label="Shopify order status"
            value={filters.shopifyStatus ?? ""}
            onChange={(e) => set("shopifyStatus", e.target.value)}
          >
            <option value="">Any Shopify status</option>
            <option value="paid">Paid</option>
            <option value="partially_refunded">Partially refunded</option>
            <option value="refunded">Refunded</option>
          </Select>
          <Select
            aria-label="Assignee"
            value={filters.assignee ?? ""}
            onChange={(e) => set("assignee", e.target.value)}
          >
            <option value="">Anyone</option>
            <option value="none">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Input
            aria-label="From date"
            type="date"
            value={filters.from ?? ""}
            onChange={(e) => set("from", e.target.value)}
          />
          <Input
            aria-label="To date"
            type="date"
            value={filters.to ?? ""}
            onChange={(e) => set("to", e.target.value)}
          />
          <Input
            aria-label="Minimum amount (USD)"
            type="number"
            min={0}
            placeholder="Min $"
            value={filters.minAmount ? String(Number(filters.minAmount) / 100) : ""}
            onChange={(e) =>
              set("minAmount", e.target.value ? String(Math.round(Number(e.target.value) * 100)) : "")
            }
          />
          <Input
            aria-label="Maximum amount (USD)"
            type="number"
            min={0}
            placeholder="Max $"
            value={filters.maxAmount ? String(Number(filters.maxAmount) / 100) : ""}
            onChange={(e) =>
              set("maxAmount", e.target.value ? String(Math.round(Number(e.target.value) * 100)) : "")
            }
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFilters({});
              setSearch("");
              setPage(1);
            }}
          >
            Clear filters
          </Button>
          <Button asChild variant="secondary" size="sm">
            <a href={`/api/cases/export?${filterQs}`}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </Button>
          {canAssign && selected.size > 0 && (
            <div className="ml-auto flex items-center gap-2 rounded-lg bg-blue-50 p-1.5 pl-3">
              <span className="text-sm font-medium text-blue-900">{selected.size} selected</span>
              <Select
                aria-label="Bulk assignee"
                className="h-8 w-44"
                value={bulkAssignee}
                onChange={(e) => setBulkAssignee(e.target.value)}
              >
                <option value="">Assign to…</option>
                <option value="none">Unassign</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Button size="sm" disabled={!bulkAssignee} onClick={() => void bulkAssign()}>
                <UserPlus className="h-4 w-4" /> Assign
              </Button>
            </div>
          )}
        </div>
      </Card>

      {error ? (
        <ErrorState message="Couldn't load cases." onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title="No cases match your filters"
          description="Try clearing filters or searching for something else."
        />
      ) : (
        data && (
          <Card className={isFetching ? "opacity-70" : ""}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-sm">
                <caption className="sr-only">Refund cases</caption>
                <thead className="border-b border-slate-200 bg-slate-50 text-xs tracking-wide text-slate-600 uppercase">
                  <tr>
                    {canAssign && (
                      <th className="w-10 px-3 py-3">
                        <Checkbox
                          aria-label="Select all"
                          checked={data.items.length > 0 && data.items.every((r) => selected.has(r.id))}
                          onCheckedChange={(c) =>
                            setSelected(c ? new Set(data.items.map((r) => r.id)) : new Set())
                          }
                        />
                      </th>
                    )}
                    <th className="px-3 py-3">Case</th>
                    <th className="px-3 py-3">
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold uppercase"
                        onClick={() => toggleSort("createdAt")}
                      >
                        Created <SortIcon active={sort.key === "createdAt"} dir={sort.dir} />
                      </button>
                    </th>
                    <th className="px-3 py-3">Customer</th>
                    <th className="px-3 py-3">Order</th>
                    <th className="px-3 py-3">Type / reason</th>
                    <th className="px-3 py-3 text-right">
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold uppercase"
                        onClick={() => toggleSort("requestedAmount")}
                      >
                        Requested <SortIcon active={sort.key === "requestedAmount"} dir={sort.dir} />
                      </button>
                    </th>
                    <th className="px-3 py-3">AI rec.</th>
                    <th className="px-3 py-3">Risk</th>
                    <th className="px-3 py-3">
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 font-semibold uppercase"
                        onClick={() => toggleSort("status")}
                      >
                        Status <SortIcon active={sort.key === "status"} dir={sort.dir} />
                      </button>
                    </th>
                    <th className="px-3 py-3">Assigned</th>
                    <th className="px-3 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      {canAssign && (
                        <td className="px-3 py-3">
                          <Checkbox
                            aria-label={`Select ${r.caseNumber}`}
                            checked={selected.has(r.id)}
                            onCheckedChange={(c) =>
                              setSelected((s) => {
                                const n = new Set(s);
                                if (c) n.add(r.id);
                                else n.delete(r.id);
                                return n;
                              })
                            }
                          />
                        </td>
                      )}
                      <td className="px-3 py-3">
                        <Link
                          href={`/dashboard/cases/${r.id}`}
                          className="font-mono text-xs font-semibold text-blue-800 hover:underline"
                        >
                          {r.caseNumber}
                        </Link>
                        <div className="mt-1">
                          <CasePriorityBadge priority={r.priority} />
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                        {new Date(r.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-900">{r.customerName}</p>
                        <p className="text-xs text-slate-600">{r.customerEmail}</p>
                      </td>
                      <td className="px-3 py-3">#{r.orderNumber}</td>
                      <td className="px-3 py-3">
                        <p>{titleCase(r.requestType)}</p>
                        <p className="text-xs text-slate-600">{titleCase(r.reason)}</p>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <MoneyDisplay cents={r.requestedAmount} currency={r.currency} strong />
                      </td>
                      <td className="px-3 py-3">
                        <DecisionBadge decision={r.aiDecision} />
                      </td>
                      <td className="px-3 py-3">
                        <RiskBadge level={r.riskLevel} />
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="px-3 py-3 text-slate-700">
                        {r.assignedUser?.name ?? <span className="text-slate-500">Unassigned</span>}
                      </td>
                      <td className="px-3 py-3">
                        <Button asChild size="sm" variant="secondary">
                          <Link href={`/dashboard/cases/${r.id}`}>Review</Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-700">
              <span>
                {data.total} case{data.total === 1 ? "" : "s"} · page {data.page} of {totalPages}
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
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Card>
        )
      )}
    </div>
  );
}
