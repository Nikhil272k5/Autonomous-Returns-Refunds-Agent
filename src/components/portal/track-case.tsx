"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { api } from "@/lib/client-api";
import { Badge } from "@/components/shared/badges";
import { StatusStepper } from "@/components/shared/timeline";
import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { formatMoney, titleCase } from "@/lib/utils";

interface PublicCase {
  caseNumber: string;
  status: string;
  statusCode: string;
  createdAt: string;
  updatedAt: string;
  orderNumber: string;
  requestType: string;
  reason: string;
  requestedAmount: number;
  currency: string;
  refundedAmount: number;
  items: { title: string; quantity: number }[];
  messages: {
    id: string;
    direction: "INBOUND" | "OUTBOUND";
    subject: string | null;
    body: string;
    createdAt: string;
  }[];
}

const TONE: Record<string, "blue" | "green" | "yellow" | "red" | "slate" | "orange"> = {
  RECEIVED: "blue",
  UNDER_REVIEW: "blue",
  MORE_INFO_NEEDED: "yellow",
  PENDING_HUMAN_APPROVAL: "orange",
  APPROVED: "green",
  REFUND_PROCESSING: "blue",
  REFUNDED: "green",
  REJECTED: "red",
  CLOSED: "slate",
};

export function TrackCase({ token }: { token: string }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["public-case", token],
    queryFn: () => api<PublicCase>(`/api/returns/cases/${token}`),
    refetchInterval: 30_000,
  });
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);

  async function send() {
    setSending(true);
    try {
      await api(`/api/returns/cases/${token}/message`, { method: "POST", json: { body: msg } });
      setMsg("");
      toast.success("Message sent");
      await qc.invalidateQueries({ queryKey: ["public-case", token] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  if (isLoading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40" />
        <Skeleton className="h-32" />
      </div>
    );
  if (error || !data)
    return (
      <ErrorState
        message="We couldn't find that request. Check your tracking link."
        onRetry={() => void refetch()}
      />
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">Request</p>
          <h1 className="font-mono text-2xl font-semibold text-slate-900">{data.caseNumber}</h1>
        </div>
        <Badge tone={TONE[data.statusCode] ?? "slate"} className="px-3 py-1 text-sm">
          {data.status}
        </Badge>
      </div>

      <Card>
        <CardContent>
          <StatusStepper current={data.statusCode} />
        </CardContent>
      </Card>

      {data.statusCode === "MORE_INFO_NEEDED" && (
        <p role="status" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
          We need a little more information to continue. Please reply in the message box below.
        </p>
      )}
      {data.statusCode === "REFUNDED" && (
        <p role="status" className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">
          Your refund of <strong>{formatMoney(data.refundedAmount, data.currency)}</strong> has been issued.
          It can take 5–10 business days to appear with your bank.
        </p>
      )}
      {data.statusCode === "REJECTED" && (
        <p role="status" className="rounded-lg bg-red-50 p-4 text-sm text-red-900">
          We weren&apos;t able to approve this request. You can reply below if you have more information.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Request details</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-slate-600">Order</dt>
              <dd className="font-medium">#{data.orderNumber}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Submitted</dt>
              <dd className="font-medium">{new Date(data.createdAt).toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Type</dt>
              <dd className="font-medium">{titleCase(data.requestType)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Reason</dt>
              <dd className="font-medium">{titleCase(data.reason)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Amount requested</dt>
              <dd className="font-medium">{formatMoney(data.requestedAmount, data.currency)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Last updated</dt>
              <dd className="font-medium">{new Date(data.updatedAt).toLocaleString()}</dd>
            </div>
          </dl>
          <ul className="mt-4 list-inside list-disc text-sm text-slate-800">
            {data.items.map((i, k) => (
              <li key={k}>
                {i.quantity} × {i.title}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Messages</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {data.messages.length === 0 && <p className="text-sm text-slate-600">No messages yet.</p>}
          {data.messages.map((m) => (
            <div
              key={m.id}
              className={
                m.direction === "INBOUND"
                  ? "ml-8 rounded-lg bg-blue-50 p-3"
                  : "mr-8 rounded-lg bg-slate-50 p-3"
              }
            >
              <p className="text-xs font-medium text-slate-600">
                {m.direction === "INBOUND" ? "You" : "Support"} · {new Date(m.createdAt).toLocaleString()}
              </p>
              <p className="mt-1 text-sm whitespace-pre-wrap text-slate-900">
                {m.body.split("\n\nTrack your request:")[0]}
              </p>
            </div>
          ))}
          {!["REFUNDED", "CLOSED"].includes(data.statusCode) && (
            <div>
              <label htmlFor="reply" className="mb-1.5 block text-sm font-medium">
                Reply to our team
              </label>
              <Textarea
                id="reply"
                value={msg}
                onChange={(e) => setMsg(e.target.value)}
                maxLength={2000}
                placeholder="Add details or answer our questions…"
              />
              <Button className="mt-2" onClick={() => void send()} loading={sending} disabled={!msg.trim()}>
                <Send className="h-4 w-4" /> Send message
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
