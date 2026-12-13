"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Clock,
  DollarSign,
  FolderOpen,
  Gauge,
  Hourglass,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import { api } from "@/lib/client-api";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { ErrorState, EmptyState } from "@/components/shared/states";
import {
  CasePriorityBadge,
  INTERNAL_STATUS_LABEL,
  MoneyDisplay,
  StatusBadge,
} from "@/components/shared/badges";
import { ActivityTimeline } from "@/components/shared/timeline";
import { formatMoney, titleCase } from "@/lib/utils";

interface Metrics {
  totals: {
    total: number;
    pendingReview: number;
    pendingApproval: number;
    approvedAmount: number;
    refundedThisMonth: number;
    avgResolutionHours: number;
    agreementRate: number | null;
    decisionsCompared: number;
  };
  byStatus: { status: string; count: number }[];
  reasons: { reason: string; count: number }[];
  topProducts: { title: string; count: number }[];
  trend: { date: string; count: number; amount: number }[];
  activity: { id: string; createdAt: string; action: string; actorType: string; status: string }[];
  attention: {
    id: string;
    caseNumber: string;
    status: string;
    priority: string;
    customer: string;
    orderNumber: string;
    requestedAmount: number;
    currency: string;
    failureReason: string | null;
  }[];
}

export const CHART_COLORS = [
  "#1d4ed8",
  "#6d28d9",
  "#059669",
  "#d97706",
  "#dc2626",
  "#0891b2",
  "#64748b",
  "#be185d",
  "#4d7c0f",
];

function Kpi({
  label,
  value,
  icon: Icon,
  tone = "text-blue-700 bg-blue-50",
  hint,
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ElementType;
  tone?: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-start gap-3 p-4">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-600">{label}</p>
          <p className="mt-0.5 text-xl font-semibold text-slate-900">{value}</p>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

export function Overview() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["metrics"],
    queryFn: () => api<Metrics>("/api/dashboard/metrics"),
  });
  if (error) return <ErrorState message="Couldn't load dashboard metrics." onRetry={() => void refetch()} />;
  if (isLoading || !data)
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );
  const t = data.totals;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Total refund requests" value={t.total} icon={FolderOpen} />
        <Kpi
          label="Pending review"
          value={t.pendingReview}
          icon={Hourglass}
          tone="bg-amber-50 text-amber-700"
        />
        <Kpi
          label="Pending approval"
          value={t.pendingApproval}
          icon={Clock}
          tone="bg-orange-50 text-orange-700"
        />
        <Kpi
          label="Approved refund amount"
          value={formatMoney(t.approvedAmount)}
          icon={ThumbsUp}
          tone="bg-emerald-50 text-emerald-700"
        />
        <Kpi
          label="Refunded this month"
          value={formatMoney(t.refundedThisMonth)}
          icon={DollarSign}
          tone="bg-emerald-50 text-emerald-700"
        />
        <Kpi
          label="Avg. resolution time"
          value={t.avgResolutionHours ? `${t.avgResolutionHours} h` : "—"}
          icon={Gauge}
        />
        <Kpi
          label="AI–human agreement"
          value={t.agreementRate === null ? "—" : `${t.agreementRate}%`}
          icon={TrendingUp}
          tone="bg-violet-50 text-violet-700"
          hint={`${t.decisionsCompared} decisions compared`}
        />
        <Kpi
          label="Needs attention"
          value={data.attention.length}
          icon={AlertTriangle}
          tone="bg-red-50 text-red-700"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Refund volume — last 30 days</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.trend} margin={{ left: -20, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) => d.slice(5)}
                  tick={{ fontSize: 11 }}
                  interval={4}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v, n) => (n === "amount" ? formatMoney(Number(v)) : v)} />
                <Line
                  type="monotone"
                  dataKey="count"
                  name="Requests"
                  stroke="#1d4ed8"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Requests by status</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.byStatus.map((s) => ({
                    name: INTERNAL_STATUS_LABEL[s.status] ?? s.status,
                    value: s.count,
                  }))}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={45}
                  outerRadius={80}
                  paddingAngle={2}
                >
                  {data.byStatus.map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Refund reasons</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.reasons.map((r) => ({ ...r, reason: titleCase(r.reason) }))}
                layout="vertical"
                margin={{ left: 40 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="reason" tick={{ fontSize: 11 }} width={110} />
                <Tooltip />
                <Bar dataKey="count" fill="#6d28d9" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Top products returned</CardTitle>
          </CardHeader>
          <CardContent>
            {data.topProducts.length === 0 ? (
              <EmptyState title="No returns yet" />
            ) : (
              <ol className="space-y-3">
                {data.topProducts.map((p, i) => (
                  <li key={p.title} className="flex items-center gap-3 text-sm">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <span className="font-semibold tabular-nums">{p.count}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Attention required</CardTitle>
            <Link href="/dashboard/cases" className="text-xs font-medium text-blue-700 hover:underline">
              View all cases
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {data.attention.length === 0 ? (
              <div className="p-5">
                <EmptyState title="All clear" description="No failed or urgent cases." />
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.attention.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/dashboard/cases/${c.id}`}
                      className="flex flex-wrap items-center gap-2 px-5 py-3 hover:bg-slate-50"
                    >
                      <span className="font-mono text-xs font-semibold">{c.caseNumber}</span>
                      <StatusBadge status={c.status} />
                      <CasePriorityBadge priority={c.priority} />
                      <span className="ml-auto text-sm">
                        <MoneyDisplay cents={c.requestedAmount} currency={c.currency} />
                      </span>
                      <span className="w-full text-xs text-slate-600">
                        {c.customer} · #{c.orderNumber}
                        {c.failureReason ? ` · ${c.failureReason}` : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
          </CardHeader>
          <CardContent className="max-h-96 overflow-y-auto">
            <ActivityTimeline events={data.activity} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
