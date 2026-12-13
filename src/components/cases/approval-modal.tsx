"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldAlert } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/controls";
import { MoneyDisplay } from "@/components/shared/badges";
import { formatMoney, maskRef } from "@/lib/utils";

export interface ApprovalContext {
  caseId: string;
  caseNumber: string;
  customerName: string;
  orderNumber: string;
  currency: string;
  originalPaymentCents: number;
  paymentIntentId: string | null;
  chargeId: string | null;
  recommendedCents: number;
  maxRefundableCents: number;
  decision: string;
  riskLevel: string;
  approver: { name: string; role: string };
  approvalNoteRequired: boolean;
}

/**
 * The only UI path that can trigger a Stripe refund. Requires an explicit confirmation checkbox;
 * the server re-validates everything (role, tier, amount, state) before any money moves.
 */
export function ApprovalModal({
  ctx,
  open,
  onOpenChange,
  partial,
}: {
  ctx: ApprovalContext;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  partial?: boolean;
}) {
  const qc = useQueryClient();
  const [dollars, setDollars] = useState((ctx.recommendedCents / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [riskAck, setRiskAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = Math.round(Number(dollars) * 100);
  const validAmount = Number.isFinite(amount) && amount > 0 && amount <= ctx.maxRefundableCents;
  const modified = amount !== ctx.recommendedCents;
  const risky = ctx.riskLevel === "HIGH" || ctx.riskLevel === "CRITICAL";
  const overrides = !["APPROVE", "PARTIAL_APPROVE", "RETURN_REQUIRED"].includes(ctx.decision);
  const noteRequired = ctx.approvalNoteRequired || risky || overrides;
  const ready =
    validAmount &&
    confirmed &&
    (!risky || riskAck) &&
    (!noteRequired || note.trim().length >= (risky || overrides ? 10 : 1)) &&
    (!modified || reason.trim().length > 0);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ execution: { ok: boolean; error?: string } }>(
        `/api/cases/${ctx.caseId}/${partial ? "partial-approve" : "approve"}`,
        {
          method: "POST",
          json: {
            amount,
            modifiedAmountReason: modified ? reason : undefined,
            note: note || undefined,
            confirmed,
            riskAcknowledged: risky ? riskAck : undefined,
          },
        },
      );
      if (res.execution.ok) toast.success("Approved. Refund issued via Stripe.");
      else toast.error("Approved, but refund processing failed. A manager can retry safely.");
      await qc.invalidateQueries({ queryKey: ["case", ctx.caseId] });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Approval failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        title={partial ? "Approve partial refund" : "Approve refund"}
        description="Review the details below. This action moves real money."
      >
        <div className="space-y-4 p-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-slate-50 p-3 text-sm">
            <dt className="text-slate-600">Customer</dt>
            <dd className="font-medium">{ctx.customerName}</dd>
            <dt className="text-slate-600">Order number</dt>
            <dd className="font-medium">#{ctx.orderNumber}</dd>
            <dt className="text-slate-600">Original payment</dt>
            <dd className="font-medium">
              <MoneyDisplay cents={ctx.originalPaymentCents} currency={ctx.currency} />
            </dd>
            <dt className="text-slate-600">Refund to be issued</dt>
            <dd className="text-base font-semibold text-emerald-800">
              {validAmount ? formatMoney(amount, ctx.currency) : "—"}
            </dd>
            <dt className="text-slate-600">Stripe payment intent</dt>
            <dd className="font-mono text-xs">{maskRef(ctx.paymentIntentId)}</dd>
            <dt className="text-slate-600">Stripe charge</dt>
            <dd className="font-mono text-xs">{maskRef(ctx.chargeId)}</dd>
            <dt className="text-slate-600">Approving as</dt>
            <dd className="font-medium">
              {ctx.approver.name} ({ctx.approver.role.replace("_", " ").toLowerCase()})
            </dd>
          </dl>

          <div>
            <Label htmlFor="amt">Refund amount ({ctx.currency})</Label>
            <Input
              id="amt"
              type="number"
              step="0.01"
              min="0.01"
              max={(ctx.maxRefundableCents / 100).toFixed(2)}
              value={dollars}
              onChange={(e) => setDollars(e.target.value)}
              aria-invalid={!validAmount}
            />
            <p className="mt-1 text-xs text-slate-600">
              AI recommended {formatMoney(ctx.recommendedCents, ctx.currency)} · maximum refundable{" "}
              {formatMoney(ctx.maxRefundableCents, ctx.currency)}
            </p>
          </div>
          {modified && validAmount && (
            <div>
              <Label htmlFor="mreason">Reason for changing the recommended amount (required)</Label>
              <Textarea
                id="mreason"
                className="min-h-16"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          )}
          <div>
            <Label htmlFor="anote">Approval note {noteRequired ? "(required)" : "(optional)"}</Label>
            <Textarea
              id="anote"
              className="min-h-16"
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {overrides && (
              <p className="mt-1 text-xs text-orange-800">
                The AI did not recommend approval. Document why you are overriding it.
              </p>
            )}
          </div>

          {risky && (
            <label className="flex items-start gap-2 rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900">
              <Checkbox
                checked={riskAck}
                onCheckedChange={(c) => setRiskAck(c === true)}
                className="mt-0.5"
              />
              <span>
                <strong>{ctx.riskLevel} risk.</strong> I have reviewed the risk indicators and accept
                responsibility for approving this case.
              </span>
            </label>
          )}

          <div
            role="alert"
            className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>
              <strong>Warning:</strong> Confirming will immediately trigger a Stripe refund. It cannot be
              undone from this application.
            </p>
          </div>
          <label className="flex items-start gap-2 text-sm font-medium text-slate-900">
            <Checkbox
              checked={confirmed}
              onCheckedChange={(c) => setConfirmed(c === true)}
              className="mt-0.5"
            />
            <span>I confirm that I reviewed this refund and authorize processing.</span>
          </label>
          {error && (
            <p role="alert" className="text-sm font-medium text-red-700">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="success" disabled={!ready} loading={busy} onClick={() => void submit()}>
            Confirm &amp; issue refund
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
