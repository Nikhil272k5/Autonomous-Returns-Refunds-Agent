"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bot, ImageIcon, Mail, Package, RefreshCw, RotateCcw, StickyNote } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Label, Select, Textarea } from "@/components/ui/input";
import { Badge, CasePriorityBadge, MoneyDisplay, StatusBadge } from "@/components/shared/badges";
import { ErrorState } from "@/components/shared/states";
import { ActivityTimeline } from "@/components/shared/timeline";
import { AIRecommendationCard, type Assessment } from "@/components/cases/ai-card";
import { ApprovalModal } from "@/components/cases/approval-modal";
import { WorkflowTraceViewer } from "@/components/cases/trace-viewer";
import { can, type Role } from "@/lib/auth/permissions";
import { maskRef, titleCase } from "@/lib/utils";

interface Detail {
  id: string;
  caseNumber: string;
  status: string;
  priority: string;
  requestType: string;
  reason: string;
  customerDescription: string | null;
  preferredResolution: string;
  requestedAmount: number;
  currency: string;
  failureReason: string | null;
  returnReceivedAt: string | null;
  createdAt: string;
  requiredApproverRole: string | null;
  assignedUser: { id: string; name: string } | null;
  customer: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    country: string;
    totalOrders: number;
    totalSpent: number;
    refundRequestCount: number;
    chargebackCount: number;
    accountCreatedAt: string;
  };
  order: {
    orderNumber: string;
    totalAmount: number;
    subtotalAmount: number;
    taxAmount: number;
    shippingAmount: number;
    discountAmount: number;
    refundedAmount: number;
    financialStatus: string;
    fulfillmentStatus: string;
    shippingCountry: string;
    paymentMethod: string;
    stripePaymentIntentId: string | null;
    stripeChargeId: string | null;
    trackingNumber: string | null;
    carrier: string | null;
    orderDate: string;
    deliveryDate: string | null;
    currency: string;
    items: {
      id: string;
      title: string;
      sku: string;
      quantity: number;
      unitPrice: number;
      productCategory: string;
      isFinalSale: boolean;
      isDigital: boolean;
    }[];
  };
  items: {
    id: string;
    requestedQuantity: number;
    itemCondition: string;
    orderItem: { title: string; unitPrice: number };
  }[];
  evidence: {
    id: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    scanStatus: string;
    url: string;
  }[];
  assessments: Assessment[];
  approvals: {
    id: string;
    action: string;
    approvedAmount: number | null;
    approvalNote: string | null;
    modifiedAmountReason: string | null;
    createdAt: string;
    approver: { name: string; role: string };
  }[];
  stripeRefunds: {
    id: string;
    stripeRefundId: string | null;
    amount: number;
    status: string;
    failureReason: string | null;
    createdAt: string;
  }[];
  messages: {
    id: string;
    direction: string;
    subject: string | null;
    body: string;
    createdAt: string;
    deliveryStatus: string;
  }[];
  notes: { id: string; body: string; createdAt: string; author: { name: string } }[];
  events: {
    id: string;
    createdAt: string;
    actorType: string;
    actorName: string | null;
    action: string;
    status: string;
  }[];
}
interface Payload {
  case: Detail;
  viewer: { id: string; role: Role; name: string };
  approvalNoteRequired: boolean;
}

const act = (label: string, p: Promise<unknown>) =>
  toast.promise(p, {
    loading: `${label}…`,
    success: `${label} done`,
    error: (e) => (e instanceof ApiError ? e.message : `${label} failed`),
  });

export function CaseDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["case", id],
    queryFn: () => api<Payload>(`/api/cases/${id}`),
  });
  const { data: staff } = useQuery({
    queryKey: ["staff"],
    queryFn: () =>
      api<{ users: { id: string; name: string; role: string; isActive: boolean }[] }>("/api/users"),
  });
  const [approveOpen, setApproveOpen] = useState<null | "full" | "partial">(null);
  const [trace, setTrace] = useState(false);
  const [dialog, setDialog] = useState<null | "reject" | "info" | "escalate" | "note">(null);
  const [text, setText] = useState("");
  const [customerMsg, setCustomerMsg] = useState("");
  const [busy, setBusy] = useState(false);

  if (isLoading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    );
  if (error || !data) return <ErrorState message="Couldn't load this case." onRetry={() => void refetch()} />;

  const { case: c, viewer, approvalNoteRequired } = data;
  const a = c.assessments[0];
  const reload = () => qc.invalidateQueries({ queryKey: ["case", id] });
  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await act(label, fn());
      await reload();
      setDialog(null);
      setText("");
    } catch {
      /* surfaced via toast */
    } finally {
      setBusy(false);
    }
  }
  const post = (path: string, json?: unknown) =>
    api(`/api/cases/${id}/${path}`, { method: "POST", json: json ?? {} });

  const pending = c.status === "PENDING_HUMAN_APPROVAL";
  const canApprove = can(viewer.role, "refund:approve");
  const canReject = can(viewer.role, "refund:reject");
  const canRetry = can(viewer.role, "refund:retry") && ["PROCESSING_FAILED", "APPROVED"].includes(c.status);
  const needsAdmin = c.requiredApproverRole === "ADMIN" && viewer.role !== "ADMIN";
  const terminal = ["REFUNDED", "REJECTED", "CLOSED"].includes(c.status);
  const refunded = c.stripeRefunds.filter((r) => r.status === "SUCCEEDED").reduce((s, r) => s + r.amount, 0);

  const approvalCtx = a && {
    caseId: c.id,
    caseNumber: c.caseNumber,
    customerName: `${c.customer.firstName} ${c.customer.lastName}`,
    orderNumber: c.order.orderNumber,
    currency: c.currency,
    originalPaymentCents: c.order.totalAmount,
    paymentIntentId: c.order.stripePaymentIntentId,
    chargeId: c.order.stripeChargeId,
    recommendedCents: a.recommendedRefundAmount,
    maxRefundableCents: a.maximumRefundAmount,
    decision: a.decision,
    riskLevel: a.riskLevel,
    approver: { name: viewer.name, role: viewer.role },
    approvalNoteRequired,
  };

  return (
    <div>
      <Link
        href="/dashboard/cases"
        className="mb-3 inline-flex items-center gap-1 text-sm text-slate-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> All cases
      </Link>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-xl font-semibold text-slate-900">{c.caseNumber}</h1>
        <StatusBadge status={c.status} />
        <CasePriorityBadge priority={c.priority} />
        <span className="text-sm text-slate-600">Opened {new Date(c.createdAt).toLocaleString()}</span>
      </div>

      {c.status === "PROCESSING_FAILED" && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900"
        >
          <p>
            <strong>Refund processing failed.</strong> {c.failureReason ? `Reason: ${c.failureReason}. ` : ""}
            No duplicate refund can be created: retries reuse the same idempotency key.
          </p>
          {canRetry && (
            <Button
              variant="danger"
              size="sm"
              loading={busy}
              onClick={() => void run("Retry processing", () => post("retry-processing"))}
            >
              <RotateCcw className="h-4 w-4" /> Retry safely
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Customer request</CardTitle>
              <Badge tone="slate">{titleCase(c.requestType)}</Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-slate-600">Reason</p>
                  <p className="font-medium">{titleCase(c.reason)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">Requested</p>
                  <p className="font-medium">
                    <MoneyDisplay cents={c.requestedAmount} currency={c.currency} />
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">Preferred resolution</p>
                  <p className="font-medium">{titleCase(c.preferredResolution)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">Return received</p>
                  <p className="font-medium">
                    {c.returnReceivedAt ? new Date(c.returnReceivedAt).toLocaleDateString() : "No"}
                  </p>
                </div>
              </div>
              {c.customerDescription && (
                <blockquote className="rounded-lg border-l-4 border-slate-300 bg-slate-50 p-3 text-slate-800">
                  <p className="mb-1 text-xs font-semibold text-slate-600 uppercase">
                    Customer wrote (untrusted text)
                  </p>
                  {c.customerDescription}
                </blockquote>
              )}
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {c.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span>
                      <span className="font-medium">{i.orderItem.title}</span> × {i.requestedQuantity}
                      <span className="ml-2 text-xs text-slate-600">{titleCase(i.itemCondition)}</span>
                    </span>
                    <MoneyDisplay cents={i.orderItem.unitPrice * i.requestedQuantity} currency={c.currency} />
                  </li>
                ))}
              </ul>
              {!terminal && canApprove === false && can(viewer.role, "case:analyze") && (
                <p className="text-xs text-slate-600">
                  Your role can review and submit for approval, but cannot execute refunds.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4" /> Evidence ({c.evidence.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {c.evidence.length === 0 ? (
                <p className="text-sm text-slate-600">No evidence uploaded.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {c.evidence.map((e) => (
                    <li key={e.id} className="overflow-hidden rounded-lg border border-slate-200 text-xs">
                      {e.mimeType.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={e.url}
                          alt={`Evidence: ${e.fileName}`}
                          className="h-28 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-28 items-center justify-center bg-slate-100 text-slate-600">
                          PDF
                        </div>
                      )}
                      <div className="p-2">
                        <p className="truncate font-medium">{e.fileName}</p>
                        <p className="text-slate-600">
                          {Math.round(e.fileSize / 1024)} KB · scan {e.scanStatus.toLowerCase()}
                        </p>
                        <a
                          className="text-blue-800 underline"
                          href={e.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open (signed link)
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Package className="h-4 w-4" /> Order #{c.order.orderNumber}
                </CardTitle>
                <Badge tone="blue">{titleCase(c.order.financialStatus)}</Badge>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <dl className="grid grid-cols-2 gap-1">
                  <dt className="text-slate-600">Ordered</dt>
                  <dd>{new Date(c.order.orderDate).toLocaleDateString()}</dd>
                  <dt className="text-slate-600">Delivered</dt>
                  <dd>
                    {c.order.deliveryDate
                      ? new Date(c.order.deliveryDate).toLocaleDateString()
                      : "Not confirmed"}
                  </dd>
                  <dt className="text-slate-600">Fulfillment</dt>
                  <dd>{titleCase(c.order.fulfillmentStatus)}</dd>
                  <dt className="text-slate-600">Carrier</dt>
                  <dd>
                    {c.order.carrier ?? "—"}{" "}
                    {c.order.trackingNumber ? `· ${maskRef(c.order.trackingNumber)}` : ""}
                  </dd>
                  <dt className="text-slate-600">Ship to</dt>
                  <dd>{c.order.shippingCountry}</dd>
                  <dt className="text-slate-600">Subtotal</dt>
                  <dd>
                    <MoneyDisplay cents={c.order.subtotalAmount} currency={c.currency} />
                  </dd>
                  <dt className="text-slate-600">Tax / shipping</dt>
                  <dd>
                    <MoneyDisplay cents={c.order.taxAmount} currency={c.currency} /> /{" "}
                    <MoneyDisplay cents={c.order.shippingAmount} currency={c.currency} />
                  </dd>
                  <dt className="text-slate-600">Discounts</dt>
                  <dd>
                    <MoneyDisplay cents={c.order.discountAmount} currency={c.currency} />
                  </dd>
                  <dt className="text-slate-600">Total paid</dt>
                  <dd className="font-semibold">
                    <MoneyDisplay cents={c.order.totalAmount} currency={c.currency} strong />
                  </dd>
                </dl>
                <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100 pt-1">
                  {c.order.items.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span>
                        {i.title} × {i.quantity}
                        <span className="block text-xs text-slate-600">
                          {i.sku} · {i.productCategory}
                          {i.isFinalSale ? " · Final sale" : ""}
                          {i.isDigital ? " · Digital" : ""}
                        </span>
                      </span>
                      <MoneyDisplay cents={i.unitPrice * i.quantity} currency={c.currency} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <div className="space-y-5">
              <Card>
                <CardHeader>
                  <CardTitle>Customer</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p className="font-medium">
                    {c.customer.firstName} {c.customer.lastName}
                  </p>
                  <p className="text-slate-600">{c.customer.email}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-1">
                    <dt className="text-slate-600">Orders</dt>
                    <dd>{c.customer.totalOrders}</dd>
                    <dt className="text-slate-600">Lifetime spend</dt>
                    <dd>
                      <MoneyDisplay cents={c.customer.totalSpent} currency={c.currency} />
                    </dd>
                    <dt className="text-slate-600">Refund requests</dt>
                    <dd>{c.customer.refundRequestCount}</dd>
                    <dt className="text-slate-600">Chargebacks</dt>
                    <dd className={c.customer.chargebackCount ? "font-semibold text-red-700" : ""}>
                      {c.customer.chargebackCount}
                    </dd>
                    <dt className="text-slate-600">Customer since</dt>
                    <dd>{new Date(c.customer.accountCreatedAt).toLocaleDateString()}</dd>
                  </dl>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Payment &amp; refund history</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="text-xs text-slate-600">
                    PI {maskRef(c.order.stripePaymentIntentId)} · {c.order.paymentMethod}
                  </p>
                  <p>
                    Already refunded on order:{" "}
                    <MoneyDisplay cents={c.order.refundedAmount} currency={c.currency} />
                  </p>
                  {c.stripeRefunds.length === 0 ? (
                    <p className="text-slate-600">No Stripe refunds for this case.</p>
                  ) : (
                    <ul className="space-y-1">
                      {c.stripeRefunds.map((r) => (
                        <li
                          key={r.id}
                          className="flex items-center justify-between rounded bg-slate-50 px-2 py-1.5"
                        >
                          <span className="font-mono text-xs">
                            {maskRef(r.stripeRefundId) === "—" ? "pending" : maskRef(r.stripeRefundId)}
                          </span>
                          <span className="flex items-center gap-2">
                            <MoneyDisplay cents={r.amount} currency={c.currency} />
                            <Badge
                              tone={
                                r.status === "SUCCEEDED" ? "green" : r.status === "FAILED" ? "red" : "yellow"
                              }
                            >
                              {r.status}
                            </Badge>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {refunded > 0 && (
                    <p className="font-medium text-emerald-800">
                      Refunded for this case: <MoneyDisplay cents={refunded} currency={c.currency} strong />
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Mail className="h-4 w-4" /> Conversation
              </CardTitle>
            </CardHeader>
            <CardContent>
              {c.messages.length === 0 ? (
                <p className="text-sm text-slate-600">No messages yet.</p>
              ) : (
                <ul className="space-y-3">
                  {c.messages.map((m) => (
                    <li
                      key={m.id}
                      className={`max-w-[85%] rounded-lg p-3 text-sm ${m.direction === "INBOUND" ? "bg-slate-100" : "ml-auto bg-blue-50"}`}
                    >
                      <p className="mb-1 text-xs text-slate-600">
                        {m.direction === "INBOUND" ? "Customer" : "Sent to customer"} ·{" "}
                        {new Date(m.createdAt).toLocaleString()}
                        {m.subject ? ` · ${m.subject}` : ""}
                      </p>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <StickyNote className="h-4 w-4" /> Internal notes
              </CardTitle>
              {can(viewer.role, "case:note") && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setText("");
                    setDialog("note");
                  }}
                >
                  Add note
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {c.notes.length === 0 ? (
                <p className="text-sm text-slate-600">
                  No internal notes. These are never shown to customers.
                </p>
              ) : (
                <ul className="space-y-2">
                  {c.notes.map((n) => (
                    <li key={n.id} className="rounded-lg bg-amber-50 p-3 text-sm">
                      <p className="mb-1 text-xs text-slate-600">
                        {n.author.name} · {new Date(n.createdAt).toLocaleString()}
                      </p>
                      {n.body}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Event timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityTimeline events={c.events} />
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-4 lg:self-start" aria-label="Case review sidebar">
          <Card>
            <CardHeader>
              <CardTitle>Case controls</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <Label htmlFor="assignee">Assigned reviewer</Label>
                <Select
                  id="assignee"
                  disabled={!can(viewer.role, "case:assign")}
                  value={c.assignedUser?.id ?? ""}
                  onChange={(e) =>
                    void run("Assign reviewer", () => post("assign", { assigneeId: e.target.value || null }))
                  }
                >
                  <option value="">Unassigned</option>
                  {(staff?.users ?? [])
                    .filter((u) => u.isActive && u.role !== "VIEWER")
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="priority">Priority</Label>
                <Select
                  id="priority"
                  disabled={!can(viewer.role, "case:note")}
                  value={c.priority}
                  onChange={(e) =>
                    void run("Update priority", () =>
                      api(`/api/cases/${id}`, { method: "PATCH", json: { priority: e.target.value } }),
                    )
                  }
                >
                  {["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => (
                    <option key={p} value={p}>
                      {titleCase(p)}
                    </option>
                  ))}
                </Select>
              </div>
              {c.requiredApproverRole === "ADMIN" && (
                <p className="rounded bg-orange-50 p-2 text-xs text-orange-900">
                  Escalated: requires an ADMIN approver.
                </p>
              )}
            </CardContent>
          </Card>

          {a ? (
            <AIRecommendationCard a={a} currency={c.currency} onTrace={() => setTrace(true)} />
          ) : (
            <Card className="border-violet-200">
              <CardContent className="space-y-3 text-center text-sm">
                <Bot className="mx-auto h-8 w-8 text-violet-600" aria-hidden />
                <p className="font-medium">No AI assessment yet</p>
                <p className="text-slate-600">
                  Run the RefundResolutionGraph to fetch order data, apply policy and produce a
                  recommendation.
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Decision</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {can(viewer.role, "case:analyze") && !terminal && (
                <Button
                  variant="ai"
                  className="w-full"
                  loading={busy}
                  disabled={["APPROVED", "REFUND_PROCESSING"].includes(c.status)}
                  onClick={() => void run("AI assessment", () => post("analyze"))}
                >
                  <RefreshCw className="h-4 w-4" /> {a ? "Re-run AI assessment" : "Run AI assessment"}
                </Button>
              )}
              {pending && canApprove && approvalCtx && (
                <>
                  <Button
                    variant="success"
                    className="w-full"
                    disabled={needsAdmin}
                    onClick={() => setApproveOpen("full")}
                  >
                    Approve recommendation
                  </Button>
                  <Button
                    variant="secondary"
                    className="w-full"
                    disabled={needsAdmin}
                    onClick={() => setApproveOpen("partial")}
                  >
                    Modify amount / partial approve
                  </Button>
                  {needsAdmin && (
                    <p className="text-xs text-orange-800">This case requires an administrator to approve.</p>
                  )}
                </>
              )}
              {pending && !canApprove && (
                <p className="rounded bg-slate-100 p-2 text-xs text-slate-700">
                  Only managers and administrators can approve refunds. You can add notes, request info or
                  escalate.
                </p>
              )}
              {pending && canReject && (
                <Button
                  variant="danger"
                  className="w-full"
                  onClick={() => {
                    setText("");
                    setCustomerMsg(a?.customerMessageDraft ?? "");
                    setDialog("reject");
                  }}
                >
                  Reject request
                </Button>
              )}
              {!terminal && can(viewer.role, "case:request_info") && (
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setText(a?.customerMessageDraft ?? "");
                    setDialog("info");
                  }}
                >
                  Request customer information
                </Button>
              )}
              {!terminal && can(viewer.role, "case:submit_for_approval") && (
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setText("");
                    setDialog("escalate");
                  }}
                >
                  Escalate case
                </Button>
              )}
              {canRetry && c.status === "APPROVED" && (
                <Button
                  variant="secondary"
                  className="w-full"
                  loading={busy}
                  onClick={() => void run("Process approved refund", () => post("retry-processing"))}
                >
                  Process approved refund
                </Button>
              )}
              {c.status === "PENDING_HUMAN_APPROVAL" &&
                can(viewer.role, "case:note") &&
                !c.returnReceivedAt && (
                  <Button
                    variant="ghost"
                    className="w-full"
                    onClick={() =>
                      void run("Mark return received", () =>
                        api(`/api/cases/${id}`, { method: "PATCH", json: { returnReceived: true } }),
                      )
                    }
                  >
                    Mark return received
                  </Button>
                )}
              {["REFUNDED", "REJECTED"].includes(c.status) && can(viewer.role, "case:note") && (
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() =>
                    void run("Close case", () =>
                      api(`/api/cases/${id}`, { method: "PATCH", json: { status: "CLOSED" } }),
                    )
                  }
                >
                  Close case
                </Button>
              )}
            </CardContent>
          </Card>

          {c.approvals.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Human decisions</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {c.approvals.map((p) => (
                    <li key={p.id} className="rounded-lg bg-slate-50 p-2">
                      <p className="font-medium">
                        {titleCase(p.action)}
                        {p.approvedAmount != null && (
                          <>
                            {" "}
                            · <MoneyDisplay cents={p.approvedAmount} currency={c.currency} />
                          </>
                        )}
                      </p>
                      <p className="text-xs text-slate-600">
                        {p.approver.name} · {new Date(p.createdAt).toLocaleString()}
                      </p>
                      {p.modifiedAmountReason && (
                        <p className="text-xs">Amount changed: {p.modifiedAmountReason}</p>
                      )}
                      {p.approvalNote && <p className="text-xs">“{p.approvalNote}”</p>}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </aside>
      </div>

      {approvalCtx && approveOpen && (
        <ApprovalModal
          ctx={approvalCtx}
          open
          onOpenChange={(o) => !o && setApproveOpen(null)}
          partial={approveOpen === "partial"}
        />
      )}
      <WorkflowTraceViewer caseId={id} open={trace} onOpenChange={setTrace} />

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent
          title={
            {
              reject: "Reject request",
              info: "Request customer information",
              escalate: "Escalate case",
              note: "Add internal note",
              "": "",
            }[dialog ?? ""]
          }
          description={
            dialog === "note"
              ? "Visible to staff only."
              : dialog === "escalate"
                ? "Marks the case for administrator approval."
                : undefined
          }
        >
          <div className="space-y-3 p-5">
            <Label htmlFor="dlg-text">
              {dialog === "reject"
                ? "Internal reason (required, min 5 chars)"
                : dialog === "info"
                  ? "Message to customer (editable AI draft)"
                  : dialog === "escalate"
                    ? "Reason for escalation"
                    : "Note"}
            </Label>
            <Textarea
              id="dlg-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={dialog === "info" ? 1500 : 1000}
            />
            {dialog === "reject" && (
              <>
                <Label htmlFor="dlg-msg">Message to customer (editable AI draft)</Label>
                <Textarea
                  id="dlg-msg"
                  value={customerMsg}
                  onChange={(e) => setCustomerMsg(e.target.value)}
                  maxLength={2000}
                />
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button
                variant={dialog === "reject" ? "danger" : "primary"}
                loading={busy}
                disabled={text.trim().length < (dialog === "note" ? 1 : 5)}
                onClick={() => {
                  if (dialog === "reject")
                    void run("Reject request", () =>
                      post("reject", { reason: text, customerMessage: customerMsg || undefined }),
                    );
                  else if (dialog === "info")
                    void run("Request information", () => post("request-info", { message: text }));
                  else if (dialog === "escalate")
                    void run("Escalate case", () => post("escalate", { reason: text }));
                  else void run("Add note", () => post("notes", { body: text }));
                }}
              >
                {dialog === "reject"
                  ? "Reject & notify customer"
                  : dialog === "info"
                    ? "Send request"
                    : dialog === "escalate"
                      ? "Escalate"
                      : "Save note"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
