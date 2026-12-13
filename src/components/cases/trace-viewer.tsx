"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, XCircle } from "lucide-react";
import { api } from "@/lib/client-api";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/shared/badges";
import { ErrorState, EmptyState } from "@/components/shared/states";
import { Skeleton } from "@/components/ui/card";

interface Trace {
  node: string;
  startedAt: string;
  durationMs: number;
  status: "ok" | "error";
  summary: string;
  tools: { tool: string; input: string; output: string }[];
}
interface Run {
  id: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  errorMessage: string | null;
  trace: Trace[] | null;
}

/** Shows node-level summaries and allow-listed tool calls. Never raw model chain-of-thought. */
export function WorkflowTraceViewer({
  caseId,
  open,
  onOpenChange,
}: {
  caseId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["trace", caseId],
    queryFn: () => api<{ runs: Run[] }>(`/api/cases/${caseId}/workflow-trace`),
    enabled: open,
  });
  const run = data?.runs[0];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        side="right"
        title="Agent workflow trace"
        description="RefundResolutionGraph: node summaries and tool calls (no hidden reasoning is stored or shown)."
      >
        <div className="space-y-4 p-5">
          {isLoading ? (
            <Skeleton className="h-40" />
          ) : error ? (
            <ErrorState message="Couldn't load trace." onRetry={() => void refetch()} />
          ) : !run ? (
            <EmptyState
              title="No workflow runs yet"
              description="Run the AI assessment to generate a trace."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <Badge tone={run.status === "FAILED" ? "red" : "purple"}>{run.status}</Badge>
                <span className="font-mono">{run.id}</span>
                <span>{new Date(run.startedAt).toLocaleString()}</span>
              </div>
              {run.errorMessage && (
                <p role="alert" className="text-sm text-red-700">
                  Run error recorded (see audit log).
                </p>
              )}
              <ol className="space-y-3">
                {(run.trace ?? []).map((t, i) => (
                  <li key={`${t.node}-${i}`} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        {t.status === "ok" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="ok" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-600" aria-label="error" />
                        )}
                        {i + 1}. {t.node}
                      </p>
                      <span className="text-xs text-slate-600">{t.durationMs} ms</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{t.summary}</p>
                    {t.tools.length > 0 && (
                      <ul className="mt-2 space-y-1.5">
                        {t.tools.map((tc, j) => (
                          <li key={j} className="rounded bg-slate-50 p-2 font-mono text-xs text-slate-700">
                            <span className="font-semibold text-violet-800">{tc.tool}</span>({tc.input}) →{" "}
                            {tc.output}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
