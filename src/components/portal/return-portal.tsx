"use client";

import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, ImagePlus, Loader2, Lock, PackageSearch, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/controls";
import { FieldError, Input, Label, Select, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/client-api";
import { formatMoney } from "@/lib/utils";

interface OrderView {
  orderNumber: string;
  currency: string;
  orderDate: string;
  deliveryDate: string | null;
  fulfillmentStatus: string;
  totalAmount: number;
  openCases: number;
  items: {
    shopifyLineItemId: string;
    title: string;
    quantity: number;
    refundedQuantity: number;
    unitPrice: number;
    category: string;
    isFinalSale: boolean;
    isDigital: boolean;
  }[];
}

const lookupForm = z.object({
  orderNumber: z.string().trim().min(3, "Enter your order number").max(20),
  email: z.string().trim().email("Enter the email used for the order"),
});

const TYPES = [
  ["REFUND_ONLY", "Refund only"],
  ["RETURN_AND_REFUND", "Return and refund"],
  ["EXCHANGE", "Exchange request"],
  ["DAMAGED_ITEM", "Damaged item claim"],
  ["MISSING_ITEM", "Missing item claim"],
  ["DUPLICATE_CHARGE", "Duplicate charge claim"],
] as const;
const REASONS = [
  ["CHANGED_MIND", "Changed my mind"],
  ["WRONG_ITEM", "Wrong item received"],
  ["DAMAGED_PRODUCT", "Damaged product"],
  ["NOT_AS_DESCRIBED", "Item not as described"],
  ["MISSING_ITEM", "Missing item"],
  ["DELIVERY_ISSUE", "Delivery issue"],
  ["DUPLICATE_ORDER", "Duplicate order"],
  ["UNAUTHORIZED_PURCHASE", "Unauthorized purchase"],
  ["OTHER", "Other"],
] as const;
const CONDITIONS = [
  ["UNOPENED", "Unopened"],
  ["OPENED", "Opened"],
  ["USED", "Used"],
  ["DAMAGED", "Damaged"],
  ["DEFECTIVE", "Defective"],
] as const;

const requestForm = z.object({
  requestType: z.enum([
    "REFUND_ONLY",
    "RETURN_AND_REFUND",
    "EXCHANGE",
    "DAMAGED_ITEM",
    "MISSING_ITEM",
    "DUPLICATE_CHARGE",
  ]),
  reason: z.enum([
    "CHANGED_MIND",
    "WRONG_ITEM",
    "DAMAGED_PRODUCT",
    "NOT_AS_DESCRIBED",
    "MISSING_ITEM",
    "DELIVERY_ISSUE",
    "DUPLICATE_ORDER",
    "UNAUTHORIZED_PURCHASE",
    "OTHER",
  ]),
  description: z.string().max(2000).optional(),
  preferredResolution: z.enum(["ORIGINAL_PAYMENT", "STORE_CREDIT", "EXCHANGE"]),
  consent: z.boolean().refine((v) => v, "Please accept the privacy notice to continue"),
});
type RequestValues = z.infer<typeof requestForm>;

export function ReturnPortal() {
  const [step, setStep] = useState<"lookup" | "request" | "done">("lookup");
  const [creds, setCreds] = useState<{ orderNumber: string; email: string } | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [selected, setSelected] = useState<Record<string, { quantity: number; condition: string }>>({});
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState<{ caseNumber: string; token: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const lookup = useForm<z.infer<typeof lookupForm>>({ resolver: zodResolver(lookupForm) });
  const req = useForm<RequestValues>({
    resolver: zodResolver(requestForm),
    defaultValues: {
      requestType: "RETURN_AND_REFUND",
      reason: "CHANGED_MIND",
      preferredResolution: "ORIGINAL_PAYMENT",
      consent: false,
      description: "",
    },
  });

  async function onLookup(v: z.infer<typeof lookupForm>) {
    setFormError(null);
    try {
      const res = await api<{ order: OrderView }>("/api/returns/lookup-order", { method: "POST", json: v });
      setCreds(v);
      setOrder(res.order);
      setSelected({});
      setStep("request");
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "Lookup failed. Please try again.");
    }
  }

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setUploading(true);
    try {
      for (const f of Array.from(list).slice(0, 6 - files.length)) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("/api/uploads/evidence", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new ApiError(data?.error?.message ?? "Upload failed", "UPLOAD", res.status);
        setFiles((p) => [...p, { id: data.id, name: data.fileName }]);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function onSubmit(v: RequestValues) {
    setFormError(null);
    const items = Object.entries(selected).map(([shopifyLineItemId, s]) => ({
      shopifyLineItemId,
      quantity: s.quantity,
      condition: s.condition,
    }));
    if (items.length === 0) {
      setFormError("Select at least one item.");
      return;
    }
    try {
      const res = await api<{ caseNumber: string; trackingToken: string }>("/api/returns/cases", {
        method: "POST",
        json: {
          ...creds,
          ...v,
          consent: true,
          items,
          evidenceIds: files.map((f) => f.id),
          description: v.description || undefined,
        },
      });
      setDone({ caseNumber: res.caseNumber, token: res.trackingToken });
      setStep("done");
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "We couldn't submit your request. Please try again.");
    }
  }

  if (step === "done" && done) {
    return (
      <Card>
        <CardContent className="py-10 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden />
          <h1 className="mt-4 text-2xl font-semibold text-slate-900">Request received</h1>
          <p className="mt-2 text-slate-700">
            Your reference is <strong className="font-mono">{done.caseNumber}</strong>. We&apos;ve emailed you
            a confirmation.
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Our team reviews every request before any refund is issued. Most requests are answered within 1–2
            business days.
          </p>
          <Button asChild className="mt-6">
            <Link href={`/returns/track/${done.token}`}>Track your request</Link>
          </Button>
          <p className="mx-auto mt-4 max-w-md text-xs text-slate-600">
            Save your tracking link — it&apos;s the only way to view this request without an account.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          Start a return or refund
        </h1>
        <p className="mt-1 text-slate-700">
          Tell us about your order and what went wrong. We&apos;ll take it from here.
        </p>
      </div>

      <Card>
        <CardContent>
          <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
            <PackageSearch className="h-5 w-5 text-blue-700" aria-hidden />
            1. Find your order
          </h2>
          <p className="mb-4 flex items-center gap-1.5 text-sm text-slate-600">
            <Lock className="h-3.5 w-3.5" aria-hidden />
            We verify your email before showing any order details.
          </p>
          <form onSubmit={lookup.handleSubmit(onLookup)} className="grid gap-4 sm:grid-cols-2" noValidate>
            <div>
              <Label htmlFor="orderNumber">Order number</Label>
              <Input
                id="orderNumber"
                placeholder="1001"
                autoComplete="off"
                aria-invalid={!!lookup.formState.errors.orderNumber}
                {...lookup.register("orderNumber")}
              />
              <FieldError message={lookup.formState.errors.orderNumber?.message} />
            </div>
            <div>
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                aria-invalid={!!lookup.formState.errors.email}
                {...lookup.register("email")}
              />
              <FieldError message={lookup.formState.errors.email?.message} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" loading={lookup.formState.isSubmitting}>
                Find order
              </Button>
              {step === "lookup" && formError && (
                <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                  {formError}
                </p>
              )}
              <p className="mt-3 text-xs text-slate-600">
                Demo: try order <code>1001</code> with <code>olivia.bennett@example.com</code>.
              </p>
            </div>
          </form>
        </CardContent>
      </Card>

      {step === "request" && order && (
        <form onSubmit={req.handleSubmit(onSubmit)} className="space-y-6" noValidate>
          <Card>
            <CardContent>
              <h2 className="mb-1 text-base font-semibold">2. Select the items</h2>
              <p className="mb-4 text-sm text-slate-600">
                Order #{order.orderNumber} · placed {new Date(order.orderDate).toLocaleDateString()} ·{" "}
                {order.fulfillmentStatus}
              </p>
              {order.openCases > 0 && (
                <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  There is already an open request for this order. You can still submit another, but
                  duplicates may delay a response.
                </p>
              )}
              <ul className="divide-y divide-slate-100">
                {order.items.map((it) => {
                  const remaining = it.quantity - it.refundedQuantity;
                  const sel = selected[it.shopifyLineItemId];
                  return (
                    <li key={it.shopifyLineItemId} className="flex flex-wrap items-center gap-3 py-3">
                      <Checkbox
                        id={`i-${it.shopifyLineItemId}`}
                        disabled={remaining <= 0}
                        checked={!!sel}
                        onCheckedChange={(c) =>
                          setSelected((p) => {
                            const n = { ...p };
                            if (c) n[it.shopifyLineItemId] = { quantity: 1, condition: "UNOPENED" };
                            else delete n[it.shopifyLineItemId];
                            return n;
                          })
                        }
                      />
                      <label htmlFor={`i-${it.shopifyLineItemId}`} className="min-w-0 flex-1 cursor-pointer">
                        <span className="block truncate text-sm font-medium text-slate-900">{it.title}</span>
                        <span className="text-xs text-slate-600">
                          {formatMoney(it.unitPrice, order.currency)} · qty {it.quantity}
                          {it.refundedQuantity > 0 ? ` · ${it.refundedQuantity} already refunded` : ""}
                          {it.isFinalSale ? " · final sale" : ""}
                        </span>
                      </label>
                      {sel && (
                        <div className="flex gap-2">
                          <Select
                            aria-label="Quantity"
                            className="w-20"
                            value={sel.quantity}
                            onChange={(e) =>
                              setSelected((p) => ({
                                ...p,
                                [it.shopifyLineItemId]: { ...sel, quantity: Number(e.target.value) },
                              }))
                            }
                          >
                            {Array.from({ length: remaining }, (_, i) => i + 1).map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </Select>
                          <Select
                            aria-label="Condition"
                            className="w-36"
                            value={sel.condition}
                            onChange={(e) =>
                              setSelected((p) => ({
                                ...p,
                                [it.shopifyLineItemId]: { ...sel, condition: e.target.value },
                              }))
                            }
                          >
                            {CONDITIONS.map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </Select>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <h2 className="text-base font-semibold sm:col-span-2">3. What happened?</h2>
              <div>
                <Label htmlFor="requestType">Request type</Label>
                <Select id="requestType" {...req.register("requestType")}>
                  {TYPES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="reason">Reason</Label>
                <Select id="reason" {...req.register("reason")}>
                  {REASONS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="description">Details (optional)</Label>
                <Textarea
                  id="description"
                  maxLength={2000}
                  placeholder="Anything that helps us understand the issue…"
                  {...req.register("description")}
                />
                <FieldError message={req.formState.errors.description?.message} />
              </div>
              <div>
                <Label htmlFor="preferredResolution">Preferred resolution</Label>
                <Select id="preferredResolution" {...req.register("preferredResolution")}>
                  <option value="ORIGINAL_PAYMENT">Refund to original payment method</option>
                  <option value="STORE_CREDIT">Store credit</option>
                  <option value="EXCHANGE">Exchange</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="evidence">Photos or PDF (optional)</Label>
                <label
                  htmlFor="evidence"
                  className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-400 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <ImagePlus className="h-4 w-4" aria-hidden />
                  )}{" "}
                  Add files (JPG, PNG, WEBP, PDF · 5 MB)
                </label>
                <input
                  id="evidence"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    void upload(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
              {files.length > 0 && (
                <ul className="flex flex-wrap gap-2 sm:col-span-2">
                  {files.map((f) => (
                    <li
                      key={f.id}
                      className="flex items-center gap-1.5 rounded-full bg-slate-100 py-1 pr-1.5 pl-3 text-xs text-slate-800"
                    >
                      {f.name}
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        className="rounded-full p-0.5 hover:bg-slate-200"
                        onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="sm:col-span-2">
                <div className="flex items-start gap-3">
                  <Controller
                    control={req.control}
                    name="consent"
                    render={({ field }) => (
                      <Checkbox
                        id="consent"
                        checked={field.value}
                        onCheckedChange={(c) => field.onChange(c === true)}
                        aria-describedby="consent-help"
                      />
                    )}
                  />
                  <label htmlFor="consent" id="consent-help" className="text-sm text-slate-700">
                    I agree that my order details, message and uploaded files may be processed to review this
                    request, and shared with our payment and shipping providers where needed.
                  </label>
                </div>
                <FieldError message={req.formState.errors.consent?.message} />
              </div>
            </CardContent>
          </Card>

          {formError && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
              {formError}
            </p>
          )}
          <Button type="submit" size="lg" loading={req.formState.isSubmitting} className="w-full sm:w-auto">
            Submit request
          </Button>
        </form>
      )}
    </div>
  );
}
