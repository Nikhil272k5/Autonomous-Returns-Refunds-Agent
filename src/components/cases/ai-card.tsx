"use client";

import { Bot, CircleAlert, FileSearch, ListChecks } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, DecisionBadge, MoneyDisplay, RiskBadge } from "@/components/shared/badges";
import { RULE_CATALOG } from "@/lib/policy-engine/rules";
import { titleCase } from "@/lib/utils";

export interface Calculation {
  itemSubtotal: number;
  discounts: number;
  tax: number;
  shipping: number;
  restockingFee: number;
  returnLabelFee: number;
  previousRefunded: number;
  maximumRefundable: number;
  finalRefund: number;
  cappedBy: string;
  lines?: { orderItemId: string; title: string; quantity: number; amount: number }[];
}

export interface Assessment {
  id: string;
  decision: string;
  confidenceScore: number;
  eligibilityStatus: string;
  recommendedRefundAmount: number;
  maximumRefundAmount: number;
  refundCalculationJson: Calculation;
  riskLevel: string;
  riskScore: number;
  riskFactorsJson: { code: string; label: string; points: number }[];
  reasoningSummary: string;
  customerMessageDraft: string;
  internalReviewerNotes: string;
  missingInformationJson: string[];
  appliedPolicyRuleIdsJson: string[];
  recommendedRefundType: string;
  createdAt: string;
  policy: { id: string; name: string; version: number };
}

export function RefundCalculator({ calc, currency }: { calc: Calculation; currency: string }) {
  const rows: [string, number, "add" | "sub"][] = [
    ["Item subtotal", calc.itemSubtotal, "add"],
    ["Discounts", calc.discounts, "sub"],
    ["Tax", calc.tax, "add"],
    ["Shipping", calc.shipping, "add"],
    ["Restocking fee", calc.restockingFee, "sub"],
    ["Return label fee", calc.returnLabelFee, "sub"],
  ];
  return (
    <div>
      <table className="w-full text-sm">
        <caption className="sr-only">Refund calculation breakdown</caption>
        <tbody className="divide-y divide-slate-100">
          {rows.map(([label, v, kind]) => (
            <tr key={label}>
              <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                {label}
              </th>
              <td className="py-1.5 text-right tabular-nums">
                {kind === "sub" && v > 0 ? "−" : ""}
                <MoneyDisplay cents={v} currency={currency} />
              </td>
            </tr>
          ))}
          {calc.previousRefunded > 0 && (
            <tr>
              <th scope="row" className="py-1.5 text-left font-normal text-slate-700">
                Previously refunded
              </th>
              <td className="py-1.5 text-right tabular-nums">
                −<MoneyDisplay cents={calc.previousRefunded} currency={currency} />
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-300">
            <th scope="row" className="pt-2 text-left font-semibold text-slate-900">
              Final refund total
            </th>
            <td className="pt-2 text-right text-base font-semibold tabular-nums">
              <MoneyDisplay cents={calc.finalRefund} currency={currency} strong />
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-xs text-slate-600">
        Max refundable: <MoneyDisplay cents={calc.maximumRefundable} currency={currency} />
        {calc.cappedBy !== "NONE" && <> · capped by {titleCase(calc.cappedBy)}</>}. Computed by deterministic
        server code, not the LLM.
      </p>
    </div>
  );
}

export function PolicyRuleList({ ruleIds }: { ruleIds: string[] }) {
  if (!ruleIds.length)
    return <p className="text-sm text-slate-600">No specific policy clauses were triggered.</p>;
  return (
    <ul className="space-y-2">
      {ruleIds.map((id) => {
        const r = RULE_CATALOG.find((x) => x.id === id);
        return (
          <li key={id} className="flex gap-2 text-sm">
            <Badge tone="blue">{id}</Badge>
            <span>
              <span className="font-medium text-slate-900">{r?.title ?? "Policy rule"}</span>
              {r && <span className="text-slate-600"> — {r.description}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const REFUND_TYPE_LABEL: Record<string, string> = {
  FULL_REFUND: "Full refund",
  PARTIAL_REFUND: "Partial refund",
  STORE_CREDIT: "Store credit",
  RETURN_REQUIRED: "Return required before refund",
  NO_REFUND: "No refund",
};

export function AIRecommendationCard({
  a,
  currency,
  onTrace,
}: {
  a: Assessment;
  currency: string;
  onTrace: () => void;
}) {
  const highRisk = a.riskLevel === "HIGH" || a.riskLevel === "CRITICAL";
  return (
    <Card className="border-violet-200">
      <CardHeader className="bg-violet-50/60">
        <CardTitle className="flex items-center gap-2 text-violet-900">
          <Bot className="h-4 w-4" aria-hidden /> AI analysis
        </CardTitle>
        <button
          onClick={onTrace}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100"
        >
          <FileSearch className="h-3.5 w-3.5" /> View workflow trace
        </button>
      </CardHeader>
      <CardContent className="space-y-5">
        {highRisk && (
          <div
            role="alert"
            className="flex gap-2 rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>
              <strong>{titleCase(a.riskLevel)} risk.</strong> This case requires careful manual review. Quick
              approval is disabled until you acknowledge the risk factors.
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <DecisionBadge decision={a.decision} />
          <RiskBadge level={a.riskLevel} />
          <Badge tone="slate">Confidence {a.confidenceScore}%</Badge>
          <Badge tone="purple">
            Policy {a.policy.name} v{a.policy.version}
          </Badge>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-slate-600">Eligibility</dt>
            <dd className="font-medium">{titleCase(a.eligibilityStatus)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-600">Refund type</dt>
            <dd className="font-medium">
              {REFUND_TYPE_LABEL[a.recommendedRefundType] ?? titleCase(a.recommendedRefundType)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-600">Recommended amount</dt>
            <dd className="text-lg font-semibold">
              <MoneyDisplay cents={a.recommendedRefundAmount} currency={currency} strong />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-600">Risk score</dt>
            <dd className="font-medium">{a.riskScore}/100</dd>
          </div>
        </dl>
        <section aria-labelledby="why">
          <h4 id="why" className="mb-1 text-xs font-semibold tracking-wide text-slate-600 uppercase">
            Decision explanation
          </h4>
          <p className="text-sm leading-relaxed text-slate-800">{a.reasoningSummary}</p>
        </section>
        <section aria-labelledby="calc">
          <h4 id="calc" className="mb-1 text-xs font-semibold tracking-wide text-slate-600 uppercase">
            Refund calculation
          </h4>
          <RefundCalculator calc={a.refundCalculationJson} currency={currency} />
        </section>
        <section aria-labelledby="rules">
          <h4
            id="rules"
            className="mb-2 flex items-center gap-1 text-xs font-semibold tracking-wide text-slate-600 uppercase"
          >
            <ListChecks className="h-3.5 w-3.5" /> Policy rules applied
          </h4>
          <PolicyRuleList ruleIds={a.appliedPolicyRuleIdsJson} />
        </section>
        {a.missingInformationJson.length > 0 && (
          <section aria-labelledby="missing">
            <h4 id="missing" className="mb-1 text-xs font-semibold tracking-wide text-slate-600 uppercase">
              Missing information
            </h4>
            <ul className="list-disc pl-5 text-sm text-slate-800">
              {a.missingInformationJson.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </section>
        )}
        {a.riskFactorsJson.length > 0 && (
          <section aria-labelledby="risk">
            <h4 id="risk" className="mb-1 text-xs font-semibold tracking-wide text-slate-600 uppercase">
              Risk indicators
            </h4>
            <ul className="space-y-1 text-sm">
              {a.riskFactorsJson.map((f) => (
                <li key={f.code} className="flex justify-between gap-2">
                  <span>{f.label}</span>
                  <span className="text-slate-600">+{f.points}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {a.internalReviewerNotes && (
          <section aria-labelledby="notes">
            <h4 id="notes" className="mb-1 text-xs font-semibold tracking-wide text-slate-600 uppercase">
              Internal reviewer notes
            </h4>
            <p className="text-sm text-slate-800">{a.internalReviewerNotes}</p>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
