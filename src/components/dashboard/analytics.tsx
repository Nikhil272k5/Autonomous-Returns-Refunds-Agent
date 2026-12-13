"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download } from "lucide-react";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { CHART_COLORS } from "@/components/dashboard/overview";
import { formatMoney, titleCase } from "@/lib/utils";

interface Row {
  period: string;
  count: number;
  amount: number;
}
interface Analytics {
  volume: { daily: Row[]; weekly: Row[]; monthly: Row[] };
  totalRefunded: number;
  refundRateByCategory: { category: string; returned: number; sold: number; rate: number }[];
  reasons: { name: string; value: number }[];
  outcomes: { name: string; value: number }[];
  avgResolutionHours: number;
  approvalVsRejection: { name: string; value: number }[];
  agreement: { rate: number | null; compared: number };
  confidence: { bucket: string; count: number }[];
  highRiskPct: number;
  byCurrency: { name: string; value: number }[];
  workload: { name: string; open: number; closed: number }[];
  unassigned: number;
  policyImpact: { version: string; assessments: number; manualReviewPct: number; rejectPct: number }[];
}

function ChartCard({
  title,
  empty,
  children,
}: {
  title: string;
  empty?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="h-64">
        {empty ? (
          <EmptyState title="No data yet" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {children as React.ReactElement}
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

export function AnalyticsView() {
  const [grain, setGrain] = useState<"daily" | "weekly" | "monthly">("weekly");
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["analytics"],
    queryFn: () => api<Analytics>("/api/analytics"),
  });
  if (error) return <ErrorState message="Couldn't load analytics." onRetry={() => void refetch()} />;
  if (isLoading || !data)
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-72" />
        ))}
      </div>
    );

  const exportCsv = () => {
    const lines = ["section,label,value,extra"];
    const esc = (v: string | number) =>
      `"${String(v)
        .replace(/"/g, '""')
        .replace(/^([=+\-@])/, "'$1")}"`;
    data.volume[grain].forEach((r) =>
      lines.push([`volume_${grain}`, r.period, r.count, r.amount / 100].map(esc).join(",")),
    );
    data.reasons.forEach((r) => lines.push(["reason", r.name, r.value, ""].map(esc).join(",")));
    data.outcomes.forEach((r) => lines.push(["outcome", r.name, r.value, ""].map(esc).join(",")));
    data.refundRateByCategory.forEach((r) =>
      lines.push(["category_rate", r.category, r.rate, `${r.returned}/${r.sold}`].map(esc).join(",")),
    );
    data.workload.forEach((r) => lines.push(["workload", r.name, r.open, r.closed].map(esc).join(",")));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "refund-analytics.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const stat = (label: string, v: React.ReactNode) => (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-slate-600">{label}</p>
        <p className="mt-1 text-xl font-semibold">{v}</p>
      </CardContent>
    </Card>
  );
  const pie = (rows: { name: string; value: number }[], fmt = titleCase) => (
    <PieChart>
      <Pie
        data={rows.map((r) => ({ ...r, name: fmt(r.name) }))}
        dataKey="value"
        nameKey="name"
        innerRadius={45}
        outerRadius={80}
        paddingAngle={2}
      >
        {rows.map((_, i) => (
          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
        ))}
      </Pie>
      <Tooltip />
      <Legend />
    </PieChart>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3 lg:grid-cols-4">
          {stat("Total refunded", formatMoney(data.totalRefunded))}
          {stat("Avg. resolution", `${data.avgResolutionHours} h`)}
          {stat("AI–human agreement", data.agreement.rate === null ? "—" : `${data.agreement.rate}%`)}
          {stat("High-risk cases", `${data.highRiskPct}%`)}
        </div>
        <Button variant="secondary" onClick={exportCsv}>
          <Download className="h-4 w-4" /> Export CSV
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Refund volume</CardTitle>
            <Select
              aria-label="Granularity"
              className="h-8 w-32"
              value={grain}
              onChange={(e) => setGrain(e.target.value as typeof grain)}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </Select>
          </CardHeader>
          <CardContent className="h-72">
            {data.volume[grain].length === 0 ? (
              <EmptyState title="No data yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.volume[grain].map((r) => ({ ...r, dollars: r.amount / 100 }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="period" fontSize={11} />
                  <YAxis yAxisId="l" allowDecimals={false} fontSize={11} />
                  <YAxis yAxisId="r" orientation="right" fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <Line
                    yAxisId="l"
                    type="monotone"
                    dataKey="count"
                    name="Requests"
                    stroke="#1d4ed8"
                    strokeWidth={2}
                  />
                  <Line
                    yAxisId="r"
                    type="monotone"
                    dataKey="dollars"
                    name="Requested $"
                    stroke="#6d28d9"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
        <ChartCard title="Top return reasons" empty={!data.reasons.length}>
          <BarChart
            data={data.reasons.map((r) => ({ ...r, name: titleCase(r.name) }))}
            layout="vertical"
            margin={{ left: 60 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" allowDecimals={false} fontSize={11} />
            <YAxis type="category" dataKey="name" fontSize={11} width={110} />
            <Tooltip />
            <Bar dataKey="value" name="Cases" fill="#1d4ed8" radius={3} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Refund outcome breakdown" empty={!data.outcomes.length}>
          {pie(data.outcomes)}
        </ChartCard>
        <ChartCard title="Return rate by category (%)" empty={!data.refundRateByCategory.length}>
          <BarChart data={data.refundRateByCategory}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="category" fontSize={11} />
            <YAxis fontSize={11} unit="%" />
            <Tooltip />
            <Bar dataKey="rate" name="Return rate" fill="#059669" radius={3} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Approval vs rejection" empty={data.approvalVsRejection.every((x) => x.value === 0)}>
          {pie(data.approvalVsRejection, (s) => s)}
        </ChartCard>
        <ChartCard title="AI confidence distribution" empty={!data.confidence.length}>
          <BarChart data={data.confidence}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="bucket" fontSize={11} />
            <YAxis allowDecimals={false} fontSize={11} />
            <Tooltip />
            <Bar dataKey="count" name="Assessments" fill="#6d28d9" radius={3} />
          </BarChart>
        </ChartCard>
        <ChartCard title="Refund value by currency / payment method" empty={!data.byCurrency.length}>
          {pie(data.byCurrency, (s) => s)}
        </ChartCard>
        <ChartCard title="Agent workload" empty={!data.workload.length}>
          <BarChart data={data.workload}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="name" fontSize={11} />
            <YAxis allowDecimals={false} fontSize={11} />
            <Tooltip />
            <Legend />
            <Bar dataKey="open" name="Open" stackId="a" fill="#d97706" />
            <Bar dataKey="closed" name="Closed" stackId="a" fill="#059669" />
          </BarChart>
        </ChartCard>
        <ChartCard title="Policy impact (manual review % / reject %)" empty={!data.policyImpact.length}>
          <BarChart data={data.policyImpact}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="version" fontSize={11} />
            <YAxis unit="%" fontSize={11} />
            <Tooltip />
            <Legend />
            <Bar dataKey="manualReviewPct" name="Manual review" fill="#d97706" />
            <Bar dataKey="rejectPct" name="Rejected" fill="#dc2626" />
          </BarChart>
        </ChartCard>
      </div>
      {data.unassigned > 0 && (
        <p className="text-sm text-slate-600">{data.unassigned} open case(s) are currently unassigned.</p>
      )}
    </div>
  );
}
