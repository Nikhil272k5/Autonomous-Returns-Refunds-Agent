"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Copy, FlaskConical, RefreshCw, XCircle } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Badge } from "@/components/shared/badges";
import { ErrorState } from "@/components/shared/states";

interface Card_ {
  provider: string;
  name: string;
  mode: string;
  configured: boolean;
  status: string;
  lastCheckedAt: string | null;
  lastSyncedAt: string | null;
  canSync: boolean;
  requiredEnv: { name: string; set: boolean }[];
  webhook: { url: string; topics: string[] } | null;
}

const STATUS_TONE: Record<string, "green" | "yellow" | "red" | "slate"> = {
  CONNECTED: "green",
  DEMO_MODE: "yellow",
  ERROR: "red",
  NOT_CONFIGURED: "slate",
};

export function IntegrationCards({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api<{ integrations: Card_[]; stripeRefundsEnabled: boolean }>("/api/integrations"),
  });
  const [busy, setBusy] = useState<string | null>(null);

  const run = useMutation({
    mutationFn: async ({ path, label }: { path: string; label: string }) => {
      setBusy(path);
      try {
        const r = await api<{ ok?: boolean; message?: string; synced?: number }>(path, {
          method: "POST",
          json: {},
        });
        if (r.ok === false) toast.error(`${label}: ${r.message ?? "failed"}`);
        else
          toast.success(
            r.synced !== undefined ? `${label}: ${r.synced} orders synced` : `${label}: ${r.message ?? "OK"}`,
          );
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : `${label} failed`);
      } finally {
        setBusy(null);
        await qc.invalidateQueries({ queryKey: ["integrations"] });
      }
    },
  });

  if (error) return <ErrorState message="Couldn't load integrations." onRetry={() => void refetch()} />;
  if (isLoading || !data)
    return (
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-56" />
        ))}
      </div>
    );

  return (
    <div className="space-y-4">
      {!data.stripeRefundsEnabled && (
        <p
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <strong>Stripe refund execution is simulated.</strong> Set <code>STRIPE_REFUNDS_ENABLED=true</code>{" "}
          with a <code>sk_test_</code> key to create real sandbox refunds after human approval.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.integrations.map((c) => {
          const testPath = ["shopify", "stripe", "llm"].includes(c.provider)
            ? `/api/integrations/${c.provider}/test`
            : null;
          return (
            <Card key={c.provider}>
              <CardHeader>
                <CardTitle>{c.name}</CardTitle>
                <div className="flex items-center gap-2">
                  {c.mode === "demo" && (
                    <Badge tone="yellow">
                      <FlaskConical className="mr-1 inline h-3 w-3" />
                      Demo mode
                    </Badge>
                  )}
                  {c.mode === "test" && <Badge tone="blue">Sandbox / test</Badge>}
                  {c.mode === "live" && <Badge tone="green">Live</Badge>}
                  <Badge tone={STATUS_TONE[c.status] ?? "slate"}>{c.status.replace("_", " ")}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-xs text-slate-600">
                  Last checked: {c.lastCheckedAt ? new Date(c.lastCheckedAt).toLocaleString() : "never"}
                  {c.canSync && (
                    <> · Last sync: {c.lastSyncedAt ? new Date(c.lastSyncedAt).toLocaleString() : "never"}</>
                  )}
                </p>
                <div>
                  <p className="mb-1 text-xs font-semibold text-slate-600 uppercase">
                    Required environment variables
                  </p>
                  <ul className="space-y-1">
                    {c.requiredEnv.map((v) => (
                      <li key={v.name} className="flex items-center gap-2 font-mono text-xs">
                        {v.set ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="set" />
                        ) : (
                          <XCircle className="h-4 w-4 text-slate-400" aria-label="not set" />
                        )}
                        {v.name}
                        <span className="font-sans text-slate-500">{v.set ? "configured" : "not set"}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-slate-500">Secret values are never sent to the browser.</p>
                </div>
                {c.webhook && (
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-semibold text-slate-600 uppercase">Webhook configuration</p>
                    <div className="mt-1 flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate text-xs">{c.webhook.url}</code>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Copy webhook URL"
                        onClick={() =>
                          void navigator.clipboard
                            .writeText(c.webhook!.url)
                            .then(() => toast.success("Copied"))
                        }
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Subscribe to: {c.webhook.topics.join(", ")}. Signatures are verified server-side.
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {testPath && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!canManage}
                      loading={busy === testPath}
                      onClick={() => run.mutate({ path: testPath, label: `${c.name} test` })}
                    >
                      Test connection
                    </Button>
                  )}
                  {c.canSync && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!canManage}
                      loading={busy === "/api/integrations/shopify/sync"}
                      onClick={() =>
                        run.mutate({ path: "/api/integrations/shopify/sync", label: "Sync orders" })
                      }
                    >
                      <RefreshCw className="h-4 w-4" /> Sync orders
                    </Button>
                  )}
                  {!canManage && (
                    <span className="self-center text-xs text-slate-500">ADMIN role required</span>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
