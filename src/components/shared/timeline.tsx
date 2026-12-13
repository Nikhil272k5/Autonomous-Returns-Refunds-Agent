import {
  Bot,
  CheckCircle2,
  CircleAlert,
  ShieldCheck,
  User as UserIcon,
  Settings2,
  UserRound,
} from "lucide-react";
import { cn, titleCase } from "@/lib/utils";

export interface TimelineEvent {
  id: string;
  createdAt: string | Date;
  actorType: string;
  actorName?: string | null;
  action: string;
  status?: string;
  detail?: string | null;
}

const ICON: Record<string, React.ElementType> = {
  AI_AGENT: Bot,
  USER: UserIcon,
  SYSTEM: Settings2,
  CUSTOMER: UserRound,
};
const TONE: Record<string, string> = {
  AI_AGENT: "bg-violet-100 text-violet-700",
  USER: "bg-blue-100 text-blue-700",
  SYSTEM: "bg-slate-100 text-slate-700",
  CUSTOMER: "bg-emerald-100 text-emerald-700",
};

const ACTION_LABEL: Record<string, string> = {
  CASE_CREATED: "Case created by customer",
  AI_ASSESSMENT_REQUESTED: "AI assessment requested",
  AI_ASSESSMENT_STARTED: "AI assessment started",
  POLICY_VERSION_USED: "Policy version applied",
  AI_RECOMMENDATION: "AI recommendation produced",
  AI_ASSESSMENT_COMPLETED: "AI assessment completed",
  RECOMMENDATION_VIEWED: "Recommendation viewed",
  REFUND_APPROVED: "Refund approved",
  REFUND_REJECTED: "Request rejected",
  AMOUNT_OVERRIDE: "Refund amount overridden",
  STRIPE_REFUND_REQUESTED: "Stripe refund requested",
  STRIPE_REFUND_RESPONSE: "Stripe responded",
  SHOPIFY_ORDER_UPDATED: "Shopify order updated",
  CUSTOMER_EMAIL_SENT: "Customer email sent",
  ORDER_REFUND_APPLIED: "Order refund totals updated",
  CASE_STATUS_CHANGED: "Case status changed",
  REFUND_PROCESSING_FAILED: "Refund processing failed",
  INFO_REQUESTED: "More information requested",
  CASE_ESCALATED: "Case escalated",
  CASE_ASSIGNED: "Case assigned",
  INTERNAL_NOTE_ADDED: "Internal note added",
  APPROVAL_DENIED: "Approval denied",
  REFUND_RETRY_REQUESTED: "Retry requested",
  CASE_UPDATED: "Case updated",
};
export const actionLabel = (a: string) => ACTION_LABEL[a] ?? titleCase(a);

export function ActivityTimeline({
  events,
  empty = "No activity yet.",
}: {
  events: TimelineEvent[];
  empty?: string;
}) {
  if (events.length === 0) return <p className="text-sm text-slate-600">{empty}</p>;
  return (
    <ol className="relative space-y-4" aria-label="Activity timeline">
      {events.map((e, i) => {
        const Icon = e.status === "FAILURE" ? CircleAlert : (ICON[e.actorType] ?? ShieldCheck);
        return (
          <li key={e.id} className="relative flex gap-3">
            {i < events.length - 1 && (
              <span
                className="absolute top-8 left-4 -ml-px h-[calc(100%-0.5rem)] w-px bg-slate-200"
                aria-hidden
              />
            )}
            <span
              className={cn(
                "z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                e.status === "FAILURE" ? "bg-red-100 text-red-700" : (TONE[e.actorType] ?? TONE.SYSTEM),
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0 pb-1">
              <p className="text-sm font-medium text-slate-900">
                {actionLabel(e.action)}{" "}
                {e.status === "FAILURE" && (
                  <span className="ml-1 text-xs font-semibold text-red-700">(failed)</span>
                )}
              </p>
              <p className="text-xs text-slate-600">
                {e.actorName ?? titleCase(e.actorType)} ·{" "}
                <time dateTime={new Date(e.createdAt).toISOString()}>
                  {new Date(e.createdAt).toLocaleString()}
                </time>
              </p>
              {e.detail && <p className="mt-0.5 text-xs break-words text-slate-600">{e.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Customer-facing progress tracker (no internal data). */
export function StatusStepper({ current }: { current: string }) {
  const steps = [
    ["RECEIVED", "Received"],
    ["UNDER_REVIEW", "Under review"],
    ["PENDING_HUMAN_APPROVAL", "Awaiting approval"],
    ["APPROVED", "Approved"],
    ["REFUNDED", "Refunded"],
  ] as const;
  const terminal = current === "REJECTED" || current === "CLOSED";
  const idx = steps.findIndex(
    ([k]) =>
      k === current ||
      (current === "MORE_INFO_NEEDED" && k === "UNDER_REVIEW") ||
      (current === "REFUND_PROCESSING" && k === "APPROVED"),
  );
  return (
    <ol className="flex items-center" aria-label="Request progress">
      {steps.map(([k, label], i) => {
        const done = !terminal && idx >= i;
        return (
          <li key={k} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <span
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold",
                  done ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600",
                )}
              >
                {done ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : i + 1}
              </span>
              <span className="hidden text-center text-xs text-slate-700 sm:block">{label}</span>
            </div>
            {i < steps.length - 1 && (
              <span
                className={cn("mx-2 h-0.5 flex-1", done && idx > i ? "bg-emerald-600" : "bg-slate-200")}
                aria-hidden
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
