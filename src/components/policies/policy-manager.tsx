"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, CheckCircle2, Copy, FileText, Plus, Save, Send } from "lucide-react";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/controls";
import { Badge } from "@/components/shared/badges";
import { ConfirmDialog, EmptyState, ErrorState } from "@/components/shared/states";
import { RULE_CATALOG, type PolicyRules } from "@/lib/policy-engine/rules";
import { cn } from "@/lib/utils";

interface Policy {
  id: string;
  name: string;
  version: number;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  structuredRulesJson: PolicyRules;
  customerFacingText: string;
  updatedAt: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  createdBy: { name: string } | null;
  publishedBy: { name: string } | null;
  _count: { assessments: number };
}

const STATUS_TONE = { DRAFT: "yellow", PUBLISHED: "green", ARCHIVED: "slate" } as const;
const usd = (cents: number) => (cents / 100).toString();
const toCents = (v: string) => Math.max(0, Math.round(Number(v || 0) * 100));

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <Label>{label}</Label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </div>
  );
}
function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 p-3">
      <div>
        <p className="text-sm font-medium text-slate-900">{label}</p>
        {hint && <p className="text-xs text-slate-600">{hint}</p>}
      </div>
      <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

export function PolicyManager({ canManage, canPublish }: { canManage: boolean; canPublish: boolean }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["policies"],
    queryFn: () => api<{ policies: Policy[] }>("/api/policies"),
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const policies = useMemo(() => data?.policies ?? [], [data]);
  const selected =
    policies.find((p) => p.id === selectedId) ??
    policies.find((p) => p.status === "PUBLISHED") ??
    policies[0];

  if (error) return <ErrorState message="Couldn't load policies." onRetry={() => void refetch()} />;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!selected)
    return <EmptyState title="No policies yet" description="Create the first policy draft to get started." />;
  // Re-keying on id + updatedAt resets the editor state whenever the server copy changes.
  return (
    <PolicyView
      key={`${selected.id}:${selected.updatedAt}`}
      policies={policies}
      selected={selected}
      onSelect={setSelectedId}
      canManage={canManage}
      canPublish={canPublish}
    />
  );
}

function PolicyView({
  policies,
  selected,
  onSelect,
  canManage,
  canPublish,
}: {
  policies: Policy[];
  selected: Policy;
  onSelect: (id: string) => void;
  canManage: boolean;
  canPublish: boolean;
}) {
  const qc = useQueryClient();
  const [rules, setRules] = useState<PolicyRules>(selected.structuredRulesJson);
  const [text, setText] = useState(selected.customerFacingText);
  const [name, setName] = useState(selected.name);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"rules" | "text" | "catalog">("rules");
  const setSelectedId = onSelect;
  const editable = canManage && selected.status === "DRAFT";
  const set = <K extends keyof PolicyRules>(k: K, v: PolicyRules[K]) => setRules((r) => ({ ...r, [k]: v }));

  async function call<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    try {
      const r = await fn();
      toast.success(label);
      await qc.invalidateQueries({ queryKey: ["policies"] });
      return r;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  }
  const save = () =>
    call("Draft saved", () =>
      api(`/api/policies/${selected.id}`, {
        method: "PATCH",
        json: { name, structuredRules: rules, customerFacingText: text },
      }),
    );
  const newVersion = async () => {
    const r = await call("New draft version created", () =>
      api<{ policy: Policy }>("/api/policies", {
        method: "POST",
        json: {
          name: selected.name,
          structuredRules: selected.structuredRulesJson,
          customerFacingText: selected.customerFacingText,
          cloneFromId: selected.id,
        },
      }),
    );
    if (r) setSelectedId(r.policy.id);
  };
  const publish = async () => {
    await call("Policy published", async () => {
      await api(`/api/policies/${selected.id}`, {
        method: "PATCH",
        json: { name, structuredRules: rules, customerFacingText: text },
      });
      return api(`/api/policies/${selected.id}/publish`, { method: "POST", json: {} });
    });
  };

  const csv = (v: string[]) => v.join(", ");
  const parseList = (v: string) =>
    v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Versions</CardTitle>
          {canManage && (
            <Button size="sm" variant="secondary" loading={busy} onClick={() => void newVersion()}>
              <Plus className="h-4 w-4" /> New
            </Button>
          )}
        </CardHeader>
        <ul className="divide-y divide-slate-100">
          {policies.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => setSelectedId(p.id)}
                className={cn(
                  "w-full cursor-pointer px-5 py-3 text-left hover:bg-slate-50",
                  p.id === selected.id && "bg-blue-50",
                )}
              >
                <span className="flex items-center justify-between">
                  <span className="text-sm font-medium">
                    {p.name} v{p.version}
                  </span>
                  <Badge tone={STATUS_TONE[p.status]}>{p.status}</Badge>
                </span>
                <span className="text-xs text-slate-600">
                  {p._count.assessments} decisions ·{" "}
                  {p.effectiveFrom
                    ? `from ${new Date(p.effectiveFrom).toLocaleDateString()}`
                    : "not effective"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="flex items-center gap-2 text-base font-semibold">
                {selected.name} v{selected.version}{" "}
                <Badge tone={STATUS_TONE[selected.status]}>{selected.status}</Badge>
              </p>
              <p className="text-xs text-slate-600">
                Created by {selected.createdBy?.name ?? "system"}
                {selected.publishedBy ? ` · published by ${selected.publishedBy.name}` : ""}. Every AI
                decision stores the policy version it used.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {selected.status !== "DRAFT" && canManage && (
                <Button variant="secondary" loading={busy} onClick={() => void newVersion()}>
                  <Copy className="h-4 w-4" /> Clone as new draft
                </Button>
              )}
              {editable && (
                <Button variant="secondary" loading={busy} onClick={() => void save()}>
                  <Save className="h-4 w-4" /> Save draft
                </Button>
              )}
              {editable && canPublish && (
                <ConfirmDialog
                  trigger={
                    <Button variant="success">
                      <Send className="h-4 w-4" /> Publish
                    </Button>
                  }
                  title={`Publish ${selected.name} v${selected.version}?`}
                  description="This becomes the active policy for new assessments and archives the currently published version. Published versions cannot be edited."
                  confirmLabel="Publish policy"
                  onConfirm={publish}
                />
              )}
              {editable && !canPublish && <Badge tone="slate">Publishing requires ADMIN</Badge>}
            </div>
          </CardContent>
        </Card>
        {selected.status !== "DRAFT" && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg bg-slate-100 p-3 text-sm text-slate-700"
          >
            <Archive className="h-4 w-4" /> This version is read-only. Clone it to make changes.
          </p>
        )}

        <div role="tablist" className="flex gap-1 border-b border-slate-200">
          {(
            [
              ["rules", "Structured rules"],
              ["text", "Customer-facing text"],
              ["catalog", "Rule catalog (R01–R16)"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                "cursor-pointer border-b-2 px-3 py-2 text-sm font-medium",
                tab === k
                  ? "border-blue-700 text-blue-800"
                  : "border-transparent text-slate-600 hover:text-slate-900",
              )}
            >
              {l}
            </button>
          ))}
        </div>

        {tab === "rules" && (
          <fieldset disabled={!editable} className="space-y-5">
            <Card>
              <CardHeader>
                <CardTitle>Return window &amp; eligibility</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field label="Policy name">
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Return window (days)">
                  <Input
                    type="number"
                    min={0}
                    max={365}
                    value={rules.returnWindowDays}
                    onChange={(e) => set("returnWindowDays", Number(e.target.value))}
                  />
                </Field>
                <Field label="Window starts from">
                  <Select
                    value={rules.windowStartsFrom}
                    onChange={(e) => set("windowStartsFrom", e.target.value as "DELIVERY" | "ORDER")}
                  >
                    <option value="DELIVERY">Delivery date</option>
                    <option value="ORDER">Order date</option>
                  </Select>
                </Field>
                <Field label="Non-returnable categories" hint="Comma-separated">
                  <Input
                    value={csv(rules.nonReturnableCategories)}
                    onChange={(e) => set("nonReturnableCategories", parseList(e.target.value))}
                  />
                </Field>
                <Toggle
                  label="Require confirmed delivery"
                  hint="Otherwise route to manual review (R02)"
                  checked={rules.requireConfirmedDelivery}
                  onChange={(v) => set("requireConfirmedDelivery", v)}
                  disabled={!editable}
                />
                <Toggle
                  label="Final sale items are non-returnable"
                  hint="Unless damaged, defective or wrong (R03)"
                  checked={rules.finalSaleNonReturnable}
                  onChange={(v) => set("finalSaleNonReturnable", v)}
                  disabled={!editable}
                />
                <Toggle
                  label="Digital goods refundable"
                  hint="R04"
                  checked={rules.digitalGoodsRefundable}
                  onChange={(v) => set("digitalGoodsRefundable", v)}
                  disabled={!editable}
                />
                <Toggle
                  label="Opened items returnable"
                  checked={rules.openedItemsReturnable}
                  onChange={(v) => set("openedItemsReturnable", v)}
                  disabled={!editable}
                />
                <Toggle
                  label="Used items returnable"
                  checked={rules.usedItemsReturnable}
                  onChange={(v) => set("usedItemsReturnable", v)}
                  disabled={!editable}
                />
                <Toggle
                  label="Physical return required before refund"
                  hint="R13"
                  checked={rules.returnRequiredBeforeRefund}
                  onChange={(v) => set("returnRequiredBeforeRefund", v)}
                  disabled={!editable}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Damaged &amp; missing items</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field label="Photo evidence required after (days)" hint="R05">
                  <Input
                    type="number"
                    min={0}
                    value={rules.damageEvidenceRequiredAfterDays}
                    onChange={(e) => set("damageEvidenceRequiredAfterDays", Number(e.target.value))}
                  />
                </Field>
                <Toggle
                  label="Evidence required for missing-item claims"
                  checked={rules.missingItemEvidenceRequired}
                  onChange={(v) => set("missingItemEvidenceRequired", v)}
                  disabled={!editable}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Refund amounts &amp; fees</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field label="Shipping refund">
                  <Select
                    value={rules.refundShipping}
                    onChange={(e) => set("refundShipping", e.target.value as PolicyRules["refundShipping"])}
                  >
                    <option value="NEVER">Never</option>
                    <option value="ONLY_IF_FAULT">Only if merchant at fault</option>
                    <option value="ALWAYS">Always</option>
                  </Select>
                </Field>
                <Toggle
                  label="Refund tax"
                  checked={rules.refundTax}
                  onChange={(v) => set("refundTax", v)}
                  disabled={!editable}
                />
                <Field label="Restocking fee (%)" hint="Applies to opened/used items (R07)">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={rules.restockingFeePercent}
                    onChange={(e) => set("restockingFeePercent", Number(e.target.value))}
                  />
                </Field>
                <Field label="Restocking fee fixed ($)">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={usd(rules.restockingFeeFixedCents)}
                    onChange={(e) => set("restockingFeeFixedCents", toCents(e.target.value))}
                  />
                </Field>
                <Field label="Return label fee ($)">
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={usd(rules.returnLabelFeeCents)}
                    onChange={(e) => set("returnLabelFeeCents", toCents(e.target.value))}
                  />
                </Field>
                <Field label="Refund method">
                  <Select
                    value={rules.refundMethod}
                    onChange={(e) => set("refundMethod", e.target.value as PolicyRules["refundMethod"])}
                  >
                    <option value="ORIGINAL_PAYMENT">Original payment method</option>
                    <option value="STORE_CREDIT">Store credit</option>
                    <option value="MANUAL_REVIEW">Manual review</option>
                  </Select>
                </Field>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Approval thresholds &amp; risk triggers</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Max automatic recommendation ($)"
                  hint="Above this the AI routes to manual review"
                >
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={usd(rules.maxAutoRecommendationCents)}
                    onChange={(e) => set("maxAutoRecommendationCents", toCents(e.target.value))}
                  />
                </Field>
                <Field label="High-value order threshold ($)" hint="R15">
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={usd(rules.highValueOrderCents)}
                    onChange={(e) => set("highValueOrderCents", toCents(e.target.value))}
                  />
                </Field>
                <Field label="Manager approval above ($)" hint="R08">
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={usd(rules.managerApprovalAboveCents)}
                    onChange={(e) => set("managerApprovalAboveCents", toCents(e.target.value))}
                  />
                </Field>
                <Field label="Administrator approval above ($)" hint="R09">
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={usd(rules.adminApprovalAboveCents)}
                    onChange={(e) => set("adminApprovalAboveCents", toCents(e.target.value))}
                  />
                </Field>
                <Field label="Max refund requests / 90 days" hint="R12 — flagged high risk when exceeded">
                  <Input
                    type="number"
                    min={1}
                    value={rules.maxRefundRequestsPer90Days}
                    onChange={(e) => set("maxRefundRequestsPer90Days", Number(e.target.value))}
                  />
                </Field>
                <Toggle
                  label="Manual review on prior chargebacks"
                  hint="R10"
                  checked={rules.manualReviewOnChargeback}
                  onChange={(v) => set("manualReviewOnChargeback", v)}
                  disabled={!editable}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Country rules</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Field label="Always manual review (ISO country codes)" hint="e.g. BR, NG">
                  <Input
                    value={csv(rules.manualReviewCountries)}
                    onChange={(e) =>
                      set(
                        "manualReviewCountries",
                        parseList(e.target.value.toUpperCase()).filter((c) => c.length === 2),
                      )
                    }
                  />
                </Field>
                <div>
                  <Label>Return window overrides</Label>
                  <ul className="space-y-2">
                    {rules.countryOverrides.map((o, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-2">
                        <Input
                          aria-label="Country"
                          className="w-20 uppercase"
                          maxLength={2}
                          value={o.country}
                          onChange={(e) =>
                            set(
                              "countryOverrides",
                              rules.countryOverrides.map((x, j) =>
                                j === i ? { ...x, country: e.target.value.toUpperCase() } : x,
                              ),
                            )
                          }
                        />
                        <Input
                          aria-label="Days"
                          type="number"
                          className="w-24"
                          value={o.returnWindowDays}
                          onChange={(e) =>
                            set(
                              "countryOverrides",
                              rules.countryOverrides.map((x, j) =>
                                j === i ? { ...x, returnWindowDays: Number(e.target.value) } : x,
                              ),
                            )
                          }
                        />
                        <span className="text-sm text-slate-600">days {o.note ? `· ${o.note}` : ""}</span>
                        {editable && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              set(
                                "countryOverrides",
                                rules.countryOverrides.filter((_, j) => j !== i),
                              )
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {editable && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="mt-2"
                      onClick={() =>
                        set("countryOverrides", [
                          ...rules.countryOverrides,
                          { country: "GB", returnWindowDays: 14 },
                        ])
                      }
                    >
                      <Plus className="h-4 w-4" /> Add override
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          </fieldset>
        )}

        {tab === "text" && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-4 w-4" /> Customer-facing policy text
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Label htmlFor="policy-text">
                Plain text or Markdown — shown to customers on the returns portal
              </Label>
              <Textarea
                id="policy-text"
                className="min-h-80 font-mono text-[13px]"
                disabled={!editable}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={20000}
              />
              <p className="text-xs text-slate-600">
                {text.length.toLocaleString()} / 20,000 characters. Rendered as escaped text; HTML is never
                injected.
              </p>
            </CardContent>
          </Card>
        )}

        {tab === "catalog" && (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-slate-100">
                {RULE_CATALOG.map((r) => (
                  <li key={r.id} className="flex gap-3 px-5 py-3 text-sm">
                    <Badge tone="blue">{r.id}</Badge>
                    <div>
                      <p className="font-medium">{r.title}</p>
                      <p className="text-slate-600">{r.description}</p>
                    </div>
                    <CheckCircle2
                      className="ml-auto h-4 w-4 shrink-0 text-emerald-600"
                      aria-label="Enforced by policy engine"
                    />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
